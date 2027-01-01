import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readBookmarksFile, readPage, writeBookmarksFile } from '../src/core/html.ts'
import { flat, inView, parseTags, search, tree, urlKey, webUrl, within } from '../src/core/library.ts'
import { merge } from '../src/core/merge.ts'
import type { Bookmark, Collection, Library } from '../src/core/types.ts'

const bookmark = (id: string, more: Partial<Bookmark> = {}): Bookmark => ({
  id, url: `https://${id}.com/`, title: id, description: '', note: '', cover: '', icon: '', tags: [], collectionId: null,
  favorite: false, broken: false, createdAt: 1000, updatedAt: 1, trashedAt: null, ...more
})
const collection = (id: string, parentId: string | null = null, more: Partial<Collection> = {}): Collection => ({ id, name: id, color: 'teal', parentId, updatedAt: 1, ...more })
const library = (bookmarks: Bookmark[], collections: Collection[] = []): Library => ({
  bookmarks: Object.fromEntries(bookmarks.map((b) => [b.id, b])),
  collections: Object.fromEntries(collections.map((c) => [c.id, c]))
})

test('changes to different fields of a bookmark are both kept', () => {
  const base = library([bookmark('a', { tags: ['old', 'both'] })])
  const mine = library([bookmark('a', { title: 'Mine', tags: ['both', 'mine'], note: 'mine', updatedAt: 5 })])
  const theirs = library([bookmark('a', { favorite: true, tags: ['old', 'both', 'theirs'], note: 'theirs', updatedAt: 9 })])
  const merged = merge(base, mine, theirs).bookmarks.a
  assert.deepEqual(merged, bookmark('a', { title: 'Mine', favorite: true, tags: ['both', 'mine', 'theirs'], note: 'theirs', updatedAt: 9 }))
  assert.deepEqual(new Set(merge(base, theirs, mine).bookmarks.a.tags), new Set(merged.tags))
})

test('a deletion spreads, unless the other side changed the bookmark', () => {
  const base = library([bookmark('a'), bookmark('b'), bookmark('c')])
  const mine = library([bookmark('b'), bookmark('c', { note: 'x', updatedAt: 2 }), bookmark('mine')])
  const theirs = library([bookmark('a'), bookmark('theirs')])
  assert.deepEqual(Object.keys(merge(base, mine, theirs).bookmarks).sort(), ['c', 'mine', 'theirs'])
})

test('with nothing in common yet, both libraries are kept', () => {
  assert.deepEqual(Object.keys(merge(library([]), library([bookmark('a')]), library([bookmark('b')])).bookmarks), ['a', 'b'])
})

test('a collection put inside itself on two computers stays reachable', () => {
  const nodes = tree(library([], [collection('a', 'b'), collection('b', 'a'), collection('c', 'b'), collection('d', 'gone')]).collections)
  assert.deepEqual(new Set(flat(nodes).map((n) => n.id)), new Set(['a', 'b', 'c', 'd']))
  const nested = tree(library([], [collection('a'), collection('b', 'a'), collection('c', 'b')]).collections)
  assert.deepEqual(within(nested, 'b'), new Set(['b', 'c']))
  assert.equal(flat(nested)[2].path, 'a / b / c')
})

test('views', () => {
  const lib = library([
    bookmark('a', { collectionId: 'in' }), bookmark('b', { collectionId: 'gone' }), bookmark('c', { trashedAt: 1, tags: ['t'] }),
    bookmark('d', { url: 'http://www.a.com?utm_source=x#part', tags: ['t'] })
  ], [collection('out'), collection('in', 'out')])
  const ids = (view: Parameters<typeof inView>[1]) => inView(lib, view).map((b) => b.id)
  assert.deepEqual(ids({ name: 'all' }), ['a', 'b', 'd'])
  assert.deepEqual(ids({ name: 'collection', id: 'out' }), ['a'])
  assert.deepEqual(ids({ name: 'unsorted' }), ['b', 'd'])
  assert.deepEqual(ids({ name: 'trash' }), ['c'])
  assert.deepEqual(ids({ name: 'tag', tag: 't' }), ['d'])
  assert.deepEqual(ids({ name: 'duplicates' }), ['a', 'd'])
})

test('search looks at every field, without accents', () => {
  const list = [bookmark('a', { title: 'Receita de Pão', tags: ['Cozinha boa'] }), bookmark('b', { note: 'pao', url: 'https://blog.b.com/' })]
  const ids = (q: string) => search(list, q).map((b) => b.id)
  assert.deepEqual(ids('pao'), ['a', 'b'])
  assert.deepEqual(ids('PÃO receita'), ['a'])
  assert.deepEqual(ids('#coz'), ['a'])
  assert.deepEqual(ids('#pao'), [])
  assert.deepEqual(ids('site:b.com pao'), ['b'])
  assert.deepEqual(ids(' '), ['a', 'b'])
})

test('addresses', () => {
  assert.equal(webUrl('example.com/a'), 'https://example.com/a')
  assert.equal(webUrl('localhost:3000'), 'http://localhost:3000/')
  assert.equal(webUrl('http://x.com'), 'http://x.com/')
  for (const bad of ['', 'hello', 'two words.com', 'javascript:alert(1)', 'file:///c:/x', 'about:config']) assert.equal(webUrl(bad), null, bad)
  assert.equal(urlKey('https://www.x.com/a/?utm_medium=1&q=2#top'), urlKey('http://x.com/a?q=2'))
  assert.notEqual(urlKey('https://x.com/#/one'), urlKey('https://x.com/#/two'))
  assert.deepEqual(parseTags(' #a, b c ,A,, '), ['A', 'b c'])
})

test('reads what a page says about itself', () => {
  const page = readPage(`<html><head><base href="/sub/"><title>Plain &amp; simple</title>
    <meta property="og:title" content="Ol&aacute;  mundo"><meta name="description" content="About">
    <meta property="og:image" content="pic.png"><link rel="shortcut icon" href="/a.ico"><link rel="icon" sizes="32x32" href="b.png">
    </head><body><svg><title>Logo</title></svg>`, 'https://x.com/page')
  assert.deepEqual(page, { title: 'Olá mundo', description: 'About', cover: 'https://x.com/sub/pic.png', icon: 'https://x.com/sub/b.png' })
  const bare = readPage('<title>A</title><svg><title>B</title></svg><meta property="og:image" content="javascript:1">', 'https://x.com/a/b')
  assert.deepEqual(bare, { title: 'A', description: '', cover: '', icon: 'https://x.com/favicon.ico' })
})

test("reads a browser's file", () => {
  const { bookmarks, skipped } = readBookmarksFile(`<!DOCTYPE NETSCAPE-Bookmark-file-1>
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Bar</H3>
    <DD>About the folder
    <DL><p>
        <DT><A HREF="https://a.com/?x=1&amp;y=2" ADD_DATE="1700000000" ICON="data:image/png;base64,AA">A &amp; B</A>
        <DT><H3>Inner</H3>
        <DL><p>
            <DT><A HREF="https://b.com" TAGS="x, y">B</A>
            <DD>Two
lines
        </DL><p>
        <DT><A HREF="javascript:void(0)">Script</A>
        <DT><A HREF="https://c.com">C</A>
    </DL><p>
    <DT><A HREF="https://d.com">D</A>
</DL><p>`)
  assert.equal(skipped, 1)
  assert.deepEqual(bookmarks.map((b) => [b.url, b.title, b.folders.join('/'), b.description]), [
    ['https://a.com/?x=1&y=2', 'A & B', 'Bar', undefined],
    ['https://b.com/', 'B', 'Bar/Inner', 'Two lines'],
    ['https://c.com/', 'C', 'Bar', undefined],
    ['https://d.com/', 'D', '', undefined]
  ])
  assert.equal(bookmarks[0].createdAt, 1700000000000)
  assert.deepEqual(bookmarks[1].tags, ['x', 'y'])
})

test('an exported file reads back the same', () => {
  const lib = library([
    bookmark('a', { title: '<b> & "q"', note: 'line 1\nline "2"', description: 'd', tags: ['x', 'y z'], favorite: true, cover: 'https://i.com/a.png', icon: 'https://i.com/i.ico', collectionId: 'in' }),
    bookmark('b'), bookmark('t', { trashedAt: 1 })
  ], [collection('out'), collection('in', 'out')])
  const { bookmarks } = readBookmarksFile(writeBookmarksFile(lib))
  assert.equal(bookmarks.length, 2)
  const { folders, ...a } = bookmarks[0]
  assert.deepEqual(folders, ['out', 'in'])
  const { title, note, description, tags, favorite, cover, icon, url, createdAt } = lib.bookmarks.a
  assert.deepEqual(a, { title, note, description, tags, favorite, cover, icon, url, createdAt })
  assert.deepEqual(bookmarks[1].folders, [])
})
