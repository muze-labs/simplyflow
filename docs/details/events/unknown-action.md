# Unknown event action

The binding name identifies the declaration to edit. Its `action` must be
the name of a function in the app's current `actions` map.

```js
events: {
  resized: { target: 'window', type: 'resize', action: 'measure' }
},
actions: {
  measure() { this.data.width = this.container.clientWidth }
}
```

If the subscription worked before, check for a removed or renamed action.
Each notification looks it up again. See [events](../../reference/events.md).
