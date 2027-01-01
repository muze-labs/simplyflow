# App module

```js
import { app } from '@muze-labs/simplyflow'
// or with the browser bundle:
const myApp = simply.app(options)
```

`app()` is the main beginner-facing API. It creates a reactive application from ordinary JavaScript data and declarative HTML attributes.

Some examples below use Metro for API calls. In a browser page, load it before using `metro.jsonApi()`:

```html
<script src="https://cdn.jsdelivr.net/npm/@muze-nl/metro/dist/everything.js"></script>
```

## `app(options)`

Creates and starts an application.

```js
const contacts = app({
  container: document.querySelector('#contacts'),

  data: {
    contacts: [],
    selectedContactId: null
  },

  api: metro.jsonApi('/api/'),

  async start() {
    this.data.contacts = await this.api.get('contacts.json')
  },

  commands: {
    selectContact(button, id) {
      this.actions.selectContact({ id })
    }
  },

  actions: {
    selectContact({ id }) {
      this.data.selectedContactId = id
    }
  }
})
```

### Options

| Option | Type | Description |
| --- | --- | --- |
| `container` | `Element` | DOM element that contains the app. Defaults to `document.body`. |
| `data` | `object` | Application data. It is converted to a reactive signal and exposed as `app.data`. |
| `attribute` | `string` | Binding attribute prefix, as in `simply.bind`. Defaults to `data-simply`. Command and behavior attributes retain their own prefixes. |
| `commands` | `object` | Command functions called from `data-simply-command`. See [Commands](command.md). |
| `events` | `object` | Named subscriptions to native events and other sources. See [Events](events.md). |
| `autoStartEvents` | `boolean` | Set to `false` to activate subscriptions manually. |
| `actions` | `object` | Named application behavior. See [Actions](action.md). |
| `routes` | `object` | URL routes. See [Routes](route.md). |
| `shortcuts` | `object` | Keyboard shortcuts. See [Shortcuts](shortcut.md). |
| `behaviors` | `object` | Reusable DOM behaviors. See [Behaviors](behavior.md). |
| `transformers` | `object` | Named binding transformers used by `data-simply-transform`. See [Binding transformers](bind-transformers.md). |
| `templates` | `object` | Named template strings inserted into the app container as `<template id="name">`. |
| `styles` | `object` | Named style strings inserted into the app container as `<style id="name.css">`. |
| `components` | `object` | Advanced/experimental reusable app option groups. Component design is still evolving. |
| `baseURL` | `string` | Base path used by the route module. |
| `start` | `function` | Optional startup function called with `this` set to the app. Routes are initialized after it finishes. |
| `destroy` | `function` | Optional synchronous app cleanup hook called with `this` set to the app. |
| `onError` | `function` | Optional error handler for `start()` and action errors. |

Custom top-level options are available as properties on the app. This is useful for services:

```js
app({
  data: {},
  api: metro.jsonApi('/api/'),

  actions: {
    async load() {
      this.data.items = await this.api.get('items.json')
    }
  }
})
```

If an unknown option looks like a typo of a built-in option, SimplyFlow logs a warning and still adds the property.

## App instance

The returned app object contains:

| Property | Description |
| --- | --- |
| `app.data` | Reactive application data. Change this in actions to update the page. |
| `app.container` | The app container element. |
| `app.events` | The current event declarations. |
| `app.eventBindings` | Subscription controller with `start()`, `stop()`, `destroy()` and `destroyed`. |
| `app.actions` | Named actions called with the app as their receiver. |
| `app.commands` | Command controller for the app container. |
| `app.routes` | Route controller. |
| `app.shortcuts` | Keyboard shortcut controller. |
| `app.behaviors` | DOM behavior controller. |
| `app.includes` | Include controller. Created automatically for the app container. |
| `app.components` | Source component definitions, including the top-level app definition. |
| `app.transformers` | The app’s merged, editable map of named binding transformers. |
| `app.binding` | Lower-level binding controller. |
| `app.destroyed` | `true` after `app.destroy()` is called. |

The app object is also available as `this` inside commands, actions, behaviors, route functions and lifecycle functions.


Each app starts with its own empty map for any omitted built-in definition
section. The controllers are ready when `simply.app()` returns, so an existing
button with `data-simply-command="save"` can use handlers added later.

```js
const editor = simply.app()
editor.actions.save = function () { this.data.saved = true }
editor.commands.save = function () { this.actions.save() }
```

## Component definitions and live edits

SimplyFlow merges nested components before their parent, siblings in declaration
order, and the top-level app definition last. Top-level startup and error handling
keep their usual lifecycle. Inspect a component through its original hierarchy.
A nested name is also available directly on `app.components` when the name is free.

The top-level definition is available as `app.components.app`. When the caller
supplies a component map, `app.components.app.components` records its root
entries in mount order. The map keeps references to the authored components.
Apps can use that order to reproduce precedence. If `A` includes `B` and
both define a `save` command, roots `{ A }` select `A.commands.save` and roots
`{ A, B }` select `B.commands.save`. Both expose `app.components.B`.

Components can supply defaults in `data`. On each mount,
SimplyFlow calls `structuredClone` on each component’s data before merging its
fields in component order. Top-level `options.data` takes precedence. A later
field replaces an earlier value, including an array or object, unless both
values are marked with `simply.mergeable()`.

Component defaults must be structured-cloneable. Use `ArrayBuffer` for binary
defaults that need independent storage. Cloning a `SharedArrayBuffer` preserves
its shared backing memory. The authored defaults remain available on the
source component.
SimplyFlow uses top-level data values and later assignments to `app.data`
without cloning them. Deleting a field removes it from the running app.

SimplyFlow reserves the exact component
name `app` at every level. Rename any component with that name before calling
`simply.app()`, or construction will throw an error.

```js
const news = simply.app({
  components: { editor },
  transformers: { label: { render: renderNewsLabel } }
})

news.transformers.label = previewLabel
```

At startup, `label` combines the app’s `render` hook with any `extract` hook
supplied by `editor`. Assigning `previewLabel` replaces the whole entry for
this app. Binding looks it up on the next render or extraction. Deleting an
entry removes it. Apps can use the authored definitions on `app.components`
to restore the entry.

## Custom definition maps

`simply.mergeable(object)` marks a custom object for composition and returns
the same object. The module export is `mergeable`. A reusable component can
import this helper from its own copy of SimplyFlow. Apps mounted by another
copy in the same window recognize the marker and each get their own editable map.
Built-in sections such as
`commands` and `transformers` already describe maps and keep their usual syntax.

```js
const editor = {
  api: simply.mergeable({ formatLabel, saveDraft })
}

const news = simply.app({
  components: { editor },
  api: simply.mergeable({ formatLabel: formatNewsLabel }),
  storage: storageService
})
```

Here `news.api` has both methods. Assigning `news.api.formatLabel` edits the
running app. The source definitions remain available on `news.components`.

Unmarked custom objects and arrays are used by reference. In this example
`news.storage === storageService`, including its getters, setters and internal
state. The marker applies only to its own map. Mark a nested custom map separately
when its members should also compose. If a later contribution at the same
property is unmarked, it supplies the whole value.

Entries in editable maps must be configurable. Composition preserves their
accessors, enumerability, writability and symbol keys.
Runtime commands, actions and
shortcuts can be assigned directly on their controllers. Register routes
with `app.routes.load(routes)` and behaviors in `app.behaviors.behaviors`.

At startup the app installs its named templates and styles into its container.
Apps that support runtime editing can update those DOM elements directly
and refresh rendered instances with [the binding’s rerender method](bind.md#refreshing-a-template).

## Binding transformers

Pass custom binding transformers through the app constructor. The app's default binding uses them automatically with `data-simply-transform`:

Transformers may be render-only functions, or objects with `render` and `extract` hooks when editable fields need to convert DOM values back to a different data shape.

```html
<a data-simply-field="story.id" data-simply-transform="storyLink">
  <span data-simply-field="story.title"></span>
</a>
```

```js
const news = simply.app({
  data: {
    story: { id: 42, title: 'A tiny dragon learns HTML' }
  },
  transformers: {
    storyLink(context, next) {
      context.value = { href: `#story/${context.value}` }
      next(context)
    }
  }
})
```

## `app.destroy()`

Stops the application and releases app-scoped listeners and observers. An app
can define a synchronous `destroy` hook alongside `start` to release resources
it owns.

```js
const contacts = simply.app({
  start() {
    this.peopleModel = simply.model({ data: [] })
  },
  destroy() {
    this.peopleModel?.destroy()
  }
})

contacts.destroy()
```

Event subscriptions stop first. The top-level hook then runs once with the app
as `this`, before SimplyFlow disposes the remaining controllers. Controller cleanup continues if the hook throws.
Destroy reports a single failure directly or groups multiple failures in an
`AggregateError`.

It destroys:

- data binding effects;
- command event listeners;
- shortcut and accesskey listeners;
- route click/popstate listeners;
- behavior observers and cleanup functions;
- include observers.

## HTML attributes used by `app()`

The app API uses `data-simply-*` attributes. The most common ones are:

| Attribute | Description |
| --- | --- |
| `data-simply-field="path"` | Shows data at `path`. One-way. |
| `data-simply-edit="path"` | Shows and edits data at `path`. |
| `data-simply-list="path"` | Repeats a template for zero, one, or many values. Arrays render each item; single values render as one item. |
| `data-simply-map="path"` | Repeats a template for a keyed object collection. |
| `data-simply-command="name"` | Calls a command. |
| `data-simply-value="value"` | Passes a value to a command. Supports dynamic values in templates. |
| `data-simply-behavior="name"` | Starts a named behavior on an element. |
| `data-simply-shortcuts="scope"` | Selects a shortcut scope. |
| `data-simply-accesskey="Control+s"` | Clicks the element when the key combination is pressed. |

## Editable fields

`data-simply-field` is one-way. It renders a single value. If the value is an array, it renders the first item. Use `data-simply-edit` when user edits should update `app.data`.

```html
<input data-simply-edit="person.name">
<span data-simply-field="person.name"></span>
```

Supported edit behavior includes text inputs, textareas, selects, multiple selects, checkbox booleans, checkbox arrays and radio groups.

## Lists and keyed collections

`data-simply-list` is designed for data where a property may contain either one value or many values. This is common with linked data. If the value is an array, SimplyFlow renders every item. If the value is a single object or scalar, SimplyFlow renders it as a one-item list. If the value is `null` or `undefined`, it renders nothing.

Use `data-simply-map` only when the object itself is a keyed collection and the property names identify the items:

```js
{
  people: {
    ada: { name: 'Ada' },
    grace: { name: 'Grace' }
  }
}
```

In that case, `:key` is the object key and `:value` is the item value.
