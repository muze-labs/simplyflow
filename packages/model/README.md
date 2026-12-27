# @muze-labs/simplyflow-model

Model helpers for sorting, filtering, paging, columns, and scrolling.

```javascript
import { model, sort, filter, paging, columns } from '@muze-labs/simplyflow-model'
```

This package depends on `@muze-labs/simplyflow-state`, is pure ESM, and is marked as side-effect-free for bundlers.

## Tracking changes in large collections

Built-in sorts automatically track their sort key and array membership.
An edit to another property leaves the sorted view alone.

```js
const films = model({data: [{title: 'Winter'}, {title: 'Summer'}]})
films.addEffect(sort({sortBy: 'title'}))
films.state.data[0].title = 'Autumn'
```

Custom comparators and filters automatically track the signal properties
they read. For large flat records, declare every field the callback uses
to enable indexed tracking. This example only reruns the filter on changes
to availability, year or the input collection.

```js
films.addEffect(filter({
  name: 'available',
  enabled: true,
  track: 'indexed',
  fields: ['available', 'year'],
  matches: film => film.available && film.year >= 2020
}))
```

Use ordinary signal reads for nested or dynamic dependencies. Set
`track: 'field'` to force them even for a built-in sort. For explicit edit
transactions, opt into manual tracking with
`sort({sortBy: 'title', track: 'collection'})`.

Collection tracking reads the underlying array directly. Replacing the input
array triggers an update. After in-place edits, including insertions and
removals, increment the revision once after the changes. For a filter named
`shown`, use `films.state.options.shown.revision++`. A downstream operation
receiving a new array from an earlier step already sees that replacement.

Keep the default when edits should automatically update the view. Writes
through ordinary, unproxied objects are invisible to signal tracking.

## Virtual scrolling

For uniform rows, pass a container and row height to `scroll`. For measured
rows, let the renderer calculate the visible window. Supply `offset` and
`rowCount` without a container and update them together in a state `batch`.
The slice updates synchronously. With `itemsPerRow` greater than one, both
values count visual rows. Call the model's `destroy()` when disposing of it.
