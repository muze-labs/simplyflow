# Invalid or duplicate list key

For `data-simply-list-key="id"`, each row must have its own stable string
or finite number in `id`. The row number in the error starts at 1.
For example, row 2 here would reuse the first row's DOM identity.

```js
[{ id: 'a', title: 'First' }, { id: 'a', title: 'Second' }]
```

Check the indicated item and the earlier items in the rendered list.
Choose a unique property relative to each item. If the list has no stable
identity, remove the list key attribute. See [lists](../../reference/bind.md#lists).
