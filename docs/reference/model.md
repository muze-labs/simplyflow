# Model module

```js
import * as model from '@muze-labs/simplyflow/model'
```

The model module creates reactive data-view pipelines. It is useful for tables and lists that need sorting, filtering, paging or virtual scrolling.

## `model(options)`

```js
const table = model.model({
  data: [
    { id: 1, name: 'Ada' },
    { id: 2, name: 'Grace' }
  ]
})
```

When imported from `@muze-labs/simplyflow/model` as a namespace, `model` contains the model constructor and helper factories. In the browser global, `simply.model` is callable and also has helper methods:

```js
const table = simply.model({ data: [] })
table.addEffect(simply.model.sort({ sortBy: 'name' }))
```

A model has:

| Property | Description |
| --- | --- |
| `state` | Reactive model state, including `data` and `options`. |
| `effects` | Pipeline outputs. The first item is the source data signal. |
| `view` | The current output signal. Usually read as `model.view.current`. |

## `model.addEffect(fn)`

Adds a transform to the pipeline. `fn` is called with the previous pipeline signal and must return a signal.

Most users use the built-in transform factories below.

## `model.destroy()`

Replacing `model.state.data` updates the source signal and the pipeline. A
model with no transforms exposes that source as `model.view`.

Call `model.destroy()` when the owner closes. It stops the source and the
effects added to this model. Repeated calls are safe. The last view stays
available, and the model is closed to new effects.

## `sort(options)`

Sorts the input data.

```js
table.addEffect(model.sort({
  sortBy: 'name',
  sortDirection: 'asc'
}))
```

Options:

| Option | Default | Description |
| --- | --- | --- |
| `sortBy` | `null` | Property name to sort by. |
| `direction` | `'asc'` | Sort direction. |
| `sortDirection` | — | Preferred direction option. Overrides `direction`. |
| `sortFn` | default comparator | Custom comparator called with `this` set to the model. |

Changing `table.state.options.sort` reruns the sort.

## `filter(options)`

Filters input rows when enabled.

```js
table.addEffect(model.filter({
  name: 'activeFilter',
  enabled: false,
  matches(row) {
    return row.active === this.state.options.activeFilter.active
  },
  active: true
}))

// later
table.state.options.activeFilter.enabled = true
```

Options:

| Option | Description |
| --- | --- |
| `name` | Required unique filter name. |
| `matches` | Required predicate called with `this` set to the model. |
| `enabled` | Filter only applies when truthy. Disabled by default if omitted. |

The filter options are stored under `model.state.options[name]`, so extra custom options may live there too.

## Tracking sort and filter dependencies

The built-in comparator automatically indexes the current `sortBy` field.
When a row belongs to several collections, editing its sort key through
a signal updates each affected view. Structural edits such as replacing
an array element, inserting a row or changing the length also update the view.

Custom comparators and predicates track their individual signal reads by
default. Set `track: 'indexed'` with a complete list of top-level fields to
use raw records in a custom callback. The same options work for `sortFn`.

```js
table.addEffect(model.filter({
  name: 'available',
  enabled: true,
  track: 'indexed',
  fields: ['year', 'available'],
  matches: film => film.available && film.year >= 2020
}))
```

Missing or empty field lists on custom callbacks use ordinary signal reads.
Keep this default for nested properties or callbacks with unknown dependencies.
An incomplete list can leave the view stale. Update the list when replacing
the callback. The option `track: 'field'` forces ordinary signal reads on
any sort or filter.

For explicit transactions, `track: 'collection'` observes replacement of
the input array and an explicit revision. After in-place edits, including
structural changes, increment `table.state.options.sort.revision` or the
named filter's revision once. Direct writes to unproxied objects are invisible
to automatic tracking. Call `table.destroy()` to release subscriptions.

## `paging(options)`

Slices input data to a page.

```js
table.addEffect(model.paging({ page: 1, pageSize: 20 }))
```

Options:

| Option | Default | Description |
| --- | --- | --- |
| `page` | `1` | Current page, starting at 1. |
| `pageSize` | `20` | Items per page. |
| `max` | calculated | Number of available pages. |

## `columns(options)`

Selects visible columns from object rows.

```js
table.addEffect(model.columns({
  columns: {
    id: {},
    name: {},
    email: { visible: false }
  }
}))
```

Columns are visible by default. Set `visible: false` to hide a column:

```js
model.columns({ id: {}, name: {}, email: { visible: false } })
```

A shorthand object shape is also supported:

```js
model.columns({ id: {}, name: {} })
```

Use `columns(schema, {sync: true})` to project a small visible slice
immediately instead of waiting for the default throttle.

## `scroll(options)`

Returns a slice suitable for virtual scrolling.

Options include:

| Option | Default | Description |
| --- | --- | --- |
| `offset` | `0` | First row offset. |
| `rowHeight` | `26` | Row height in pixels. |
| `rowCount` | `20` | Number of rows in the slice. |
| `itemsPerRow` | `1` | Items per visual row. |
| `size` | input length | Source size. |
| `scrollbar` | — | Optional scrollbar element to update. |
| `container` | — | Optional scrolling container. |

With a container, the model uses a uniform row height and schedules scroll
and resize updates on the next animation frame. A renderer with variable
row heights can supply `offset` and `rowCount` directly without a container.
These settings count visual rows and update the slice synchronously. Change
both in a single state batch. The last slice may start earlier to fill the
viewport. Destroying the model disconnects its observer and scroll listener.
