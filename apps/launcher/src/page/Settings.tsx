import { Fragment, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ClaudeSettings } from "../../../../shared/ClaudeSettings.tsx";
import { CloudflareSettings } from "../../../../shared/CloudflareSettings.tsx";
import { ComfySettings } from "../../../../shared/ComfySettings.tsx";
import { ImageServerSettings } from "../../../../shared/ImageServerSettings.tsx";
import { PixivSettings } from "../../../../shared/PixivSettings.tsx";
import { ProviderSettings } from "../../../../shared/ProviderSettings.tsx";
import { RedditSettings } from "../../../../shared/RedditSettings.tsx";
import { SettingsSidebar } from "../../../../shared/SettingsSidebar.tsx";
import { errorText, invoke, type Message } from "./api.ts";
import { changesOf, getAt, SECTIONS, type Field, type Saved, type Section } from "./fields.ts";

// By the `component` of a section.
const PAGES = { claude: ClaudeSettings, cloudflare: CloudflareSettings, comfy: ComfySettings, imageServer: ImageServerSettings };
// By the `component` of a field.
const COMPONENTS = { pixiv: PixivSettings, reddit: RedditSettings };

type Value = string | undefined;
type FieldProps = { value: Value; onChange: (value: Value) => void };

// Only a choice can be "not set"; a text is empty instead.
const valuesOf = (saved: Saved): Value[][] => SECTIONS.map(({ fields }) => fields.map((f) => getAt(saved, f.path) ?? f.initial ?? (f.options ? undefined : "")));

/** The shared settings and the edits to them. */
export function useSettings() {
  const [saved, setSaved] = useState<Saved>(); // undefined until they load
  const [values, setValues] = useState<Value[][]>([]);
  const [result, setResult] = useState<Message>({ text: "" });

  const changes = saved ? changesOf(saved, SECTIONS.map(({ fields }, i) => ({ fields, values: fields.map((f, j) => (f.options ? values[i][j] : values[i][j]?.trim())) }))) : {};
  const unsaved = Object.keys(changes).length > 0;
  // `refresh` waits for the file, and must see edits made meanwhile.
  const unsavedNow = useRef(unsaved);
  useLayoutEffect(() => void (unsavedNow.current = unsaved));

  function show(settings: Saved) {
    setSaved(settings);
    setValues(valuesOf(settings));
  }
  return {
    saved,
    values,
    result,
    unsaved,
    edit(section: number, field: number, value: Value) {
      setValues((all) => all.map((of, i) => (i === section ? of.map((v, j) => (j === field ? value : v)) : of)));
      setResult({ text: "" });
    },
    /** Shows the file's settings, unless there are edits to save. */
    async refresh() {
      try {
        const settings = await invoke<Saved>("settings");
        if (!unsavedNow.current) show(settings);
      } catch (e) {
        setResult({ text: errorText(e), error: true });
      }
    },
    async save() {
      try {
        await invoke("save_settings", { changes });
        show(await invoke<Saved>("settings"));
        setResult({ text: "Saved. Restart open apps to use the changes." });
      } catch (e) {
        setResult({ text: errorText(e), error: true });
      }
    },
  };
}

const GROUPS = [...new Set(SECTIONS.map((s) => s.group))].map((group): [string, string[]] => [group, SECTIONS.filter((s) => s.group === group && !s.under).map((s) => s.title)]);

export function Settings({ hidden, settings }: { hidden: boolean; settings: ReturnType<typeof useSettings> }) {
  const { saved, values, result, unsaved, edit, save } = settings;
  const [current, setCurrent] = useState(0);
  const section = SECTIONS[current];
  useEffect(() => void scrollTo(0, 0), [current]);

  function submit(ev: FormEvent) {
    ev.preventDefault();
    save();
  }
  return (
    <main id="settings" hidden={hidden}>
      <aside aria-label="Settings sections">
        <h1>Settings</h1>
        <SettingsSidebar groups={GROUPS} current={section.title} onSelect={(title) => setCurrent(SECTIONS.findIndex((s) => s.title === title))} />
      </aside>
      <form onSubmit={submit}>
        {saved && (
          <Fragment key={current}>
            <h2>{section.title}</h2>
            {SECTIONS.map((s, i) => (i === current || s.under === section.title) && (
              <SectionFields key={s.title} section={s} saved={saved} values={values[i]} edit={(field, value) => edit(i, field, value)} />
            ))}
          </Fragment>
        )}
        <footer>
          <p role="status" className={result.error ? "error" : "hint"}>{result.text}</p>
          {saved && <button className="primary" type="submit" disabled={!unsaved}>Save</button>}
        </footer>
      </form>
    </main>
  );
}

function SectionFields({ section, saved, values, edit }: { section: Section; saved: Saved; values: Value[]; edit: (field: number, value: Value) => void }) {
  // For the components that draw all the fields.
  const Page = section.component && PAGES[section.component];
  const keys = section.fields.map((f) => f.path.at(-1)!);
  const whole = {
    value: Object.fromEntries(keys.map((key, i) => [key, values[i] ?? ""])) as any,
    onChange: (change: Record<string, string>) => Object.entries(change).forEach(([key, value]) => edit(keys.indexOf(key), value)),
  };
  return (
    <section>
      {section.under && <h3>{section.title}</h3>}
      {section.hint && <p className="hint">{section.hint}</p>}
      {section.provider ? (
        <ProviderSettings provider={section.provider} {...whole} />
      ) : Page ? (
        <Page {...whole} />
      ) : section.fields.map((f, i) => {
        const props = { value: values[i], onChange: (value: Value) => edit(i, value) };
        const Shared = f.component && COMPONENTS[f.component];
        return Shared ? <Shared key={i} value={props.value ?? ""} onChange={props.onChange} /> : <FieldRow key={i} field={f} saved={getAt(saved, f.path)} {...props} />;
      })}
    </section>
  );
}

function FieldRow({ field: f, saved, value, onChange }: FieldProps & { field: Field; saved: Value }) {
  return (
    <div className="field">
      <label>
        <span>{f.label}</span>
        {f.options ? (
          <select value={value ?? "-unset"} onChange={(ev) => onChange(ev.target.value === "-unset" ? undefined : ev.target.value)}>
            {saved === undefined && <option value="-unset">Not set</option>}
            {Object.entries(f.options).map(([v, name]) => <option key={v} value={v}>{name}</option>)}
            {/* A value not in the list, like a full model id, is kept as its own option. */}
            {saved !== undefined && !(saved in f.options) && <option value={saved}>{saved}</option>}
          </select>
        ) : (
          <input type={f.secret ? "password" : "text"} value={value} placeholder={f.placeholder} spellCheck={false} autoComplete="off" onChange={(ev) => onChange(ev.target.value)} />
        )}
      </label>
      {f.hint && <p className="hint">{f.hint}</p>}
      {f.link && <p className="hint">Get it at <a href={f.link} target="_blank">{f.link.replace("https://", "")}</a></p>}
    </div>
  );
}
