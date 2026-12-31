import './settings.css'

// The list of settings pages, in groups that collapse. Pages go by their titles, so no two can be the same.
export function SettingsSidebar({ groups, current, onSelect }: { groups: [group: string, pages: string[]][]; current: string; onSelect: (page: string) => void }) {
  return (
    <div className="settings-sidebar">
      {groups.map(([group, pages]) => (
        <details key={group} open>
          <summary>{group}</summary>
          {pages.map((page) => <button key={page} type="button" aria-current={page === current ? 'page' : undefined} onClick={() => onSelect(page)}>{page}</button>)}
        </details>
      ))}
    </div>
  )
}
