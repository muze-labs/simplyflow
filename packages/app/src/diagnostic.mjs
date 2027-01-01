import { closest } from './suggest.mjs'

export function diagnostic(module, message, topic)
{
    return `🌊 simplyflow/${module}: ${message}\nhttps://simplyflow.docs.muze.nl/details/${module}/${topic}/`
}

export function unknown(module, name, candidates)
{
    const suggestion = closest(name, candidates)
    const hint = suggestion ? `. Did you mean "${suggestion}"?` : ''
    return diagnostic(module, `unknown ${module} "${name}"${hint}`, 'unknown-' + module)
}
