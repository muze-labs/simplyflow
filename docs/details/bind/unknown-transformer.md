# Unknown transformer

Inspect the element in the warning. Check each space-separated name in
`data-simply-transform` against the built-ins and your app's `transformers`.
For a standalone binding the default attribute is `data-flow-transform`.

```html
<span data-simply-field="name" data-simply-transform="escape_html"></span>
```

SimplyFlow skips the unknown name. Other transformers and normal rendering
can still run. A typo in `escape_html` can therefore allow markup through.
Correct it before displaying untrusted text.

See [binding transformers](../../reference/bind-transformers.md).
