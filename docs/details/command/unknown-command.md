# Unknown command

Inspect the element in the warning. The command attribute names a function
in the owning app's `commands` map. Leave out parentheses.

```html
<button data-simply-command="save">Save</button>
```

If you already have a save action, use a command to call it.

```js
commands: {
  save() { this.actions.save() }
}
```

See [commands](../../reference/command.md).
