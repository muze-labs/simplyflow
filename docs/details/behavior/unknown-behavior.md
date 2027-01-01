# Unknown behavior

Check the element's `data-simply-behavior` against the names in
`behaviors`. For example, `data-simply-behavior="tooltip"` needs a
function called `tooltip` in the owning app or one of its components.
Register it before mounting the element.

A behavior can return a function to release its resources when the
element disappears. See [behaviors](../../reference/behavior.md).
