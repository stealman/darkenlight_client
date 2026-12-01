const {readFileSync} = require('node:fs')
const {dirname, resolve} = require('node:path')
const ts = require('typescript')

function loadTsWithStubs(file, dependencies = {}, localModules = []) {
    const exports = {}
    const filename = resolve(__dirname, '..', file)
    const source = readFileSync(filename, 'utf8')
    const compiled = ts.transpileModule(source, {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020},
    }).outputText
    new Function('exports', 'require', compiled)(exports, name => {
        if (Object.hasOwn(dependencies, name)) return dependencies[name]
        if (localModules.includes(name)) {
            return loadTsWithStubs(resolve(dirname(filename), name + '.ts'), dependencies, localModules)
        }
        return {}
    })
    return exports
}

module.exports = {loadTsWithStubs}
