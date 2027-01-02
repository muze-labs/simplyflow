# 12. Templates and styles

You can add reusable templates and styles when the app starts.

```js
const sanctuary = simply.app({
  data: {
    dragons: []
  },

  templates: {
    dragonRow: html`
      <li>
        <strong data-simply-field="name"></strong>
        <span data-simply-field="mood"></span>
      </li>
    `
  },

  styles: {
    dragonCards: css`
      .dragon-card {
        border: 2px solid goldenrod;
        border-radius: 0.5rem;
        padding: 1rem;
      }
    `
  }
})
```

The `templates` option creates named `<template>` elements. The `styles` option creates named `<style>` elements.

## The `html` and `css` tags

The browser bundle provides global `html` and `css` tags:

```js
html`<p>Hello</p>`
css`p { color: purple; }`
```

They return strings. Their main purpose is to help code editors highlight HTML and CSS inside template strings.

They do not make unsafe HTML safe. If you put user text into HTML strings, escape it first.

## Use templates with lists

A list can use a template already present in the page, or one installed through `templates`.

```html
<ul data-simply-list="dragons">
  <template>
    <li>
      <strong data-simply-field="name"></strong>
      <span data-simply-field="mood"></span>
    </li>
  </template>
</ul>
```

For many beginner apps, keeping the template in HTML is easiest to read. The `templates` option is useful when a template belongs with the JavaScript that creates a feature.

## Start with a visible example

Design one row in the browser. Add `data-simply-template` to that row
and leave the sample content in place.

```html
<ul data-simply-list="dragons">
  <li data-simply-template>
    <strong data-simply-field="name">Ember</strong>
    <span data-simply-field="mood">Curious</span>
  </li>
</ul>
```

With JavaScript disabled you see Ember. When binding starts, SimplyFlow
uses the whole `li` as the template. An empty list shows no rows. The
example supplies the design and the list supplies the data.

Place the example directly inside the list, map or field. Use
`data-simply-match` to choose between examples, just as on a regular
`<template>`. The marker may be empty. A value such as
`data-simply-template="point"` labels the example in the source.
Use `<template id="…">` for a reusable template referenced by `rel`.
Avoid IDs on repeated elements.

## Repeat SVG shapes

```html
<svg viewBox="0 0 200 100" aria-label="Points" role="img">
  <g data-simply-list="points">
    <circle data-simply-template="point" cx="30" cy="50" r="5"
            data-simply-field="position"
            data-simply-transform="attributes"
            data-simply-attributes="cx cy" />
  </g>
</svg>
```

Try this data in your app.

```js
points: [
  { position: { cx: 20, cy: 40 } },
  { position: { cx: 80, cy: 15 } }
]
```

Changing the first position's `cy` moves the existing circle. To repeat
several shapes together, put the marker on a `<g>` containing them.
You can also write `<template><circle … /></template>` inside SVG.
The usual single root rule applies. Standalone `bind()` uses
`data-flow-` by default for all these attributes.

## Identify the template behind a rendered element

When SimplyFlow binds a named template, its rendered root gets
`data-simply-template` with the template ID. A list using
`<template rel="dragonRow"></template>` marks the row with `dragonRow`.
From a descendant, use `element.closest('[data-simply-template]')` to find
the nearest marked root, then look up that ID within the owning app.

On rendered rows SimplyFlow owns this attribute. It removes the source
marker when the template has no ID.
Standalone bindings use their binding prefix, so the default is
`data-flow-template`. Empty templates continue to render a comment with
the encoded `simply-template` value.

Next: [components](13-components.md).
