# Unknown action

Check the name after `this.actions.` against the keys in the running
app's `actions` map. If a component supplies the action, make sure that
component is included. Names are case sensitive.

```js
const editor = simply.app({
  actions: { save() { this.data.saved = true } }
})
editor.actions.save()
```

A missing property returns `undefined`. Calling it as a function will fail.
See [actions](../../reference/action.md).
