const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const ts = require('../admin/node_modules/typescript')

// 在隔离环境里运行真实 TS 模块，只替换微信 / CloudBase 等外部接口。
module.exports = function loadTypescript(entry, globals = {}, mocks = {}) {
  const cache = new Map()
  function load(filename) {
    filename = path.resolve(__dirname, '..', filename)
    if (cache.has(filename)) return cache.get(filename)
    const module = { exports: {} }
    cache.set(filename, module.exports)
    const nativeRequire = createRequire(filename)
    const localRequire = id => {
      if (Object.hasOwn(mocks, id)) return mocks[id]
      const resolved = path.resolve(path.dirname(filename), id)
      if (id.startsWith('.') && fs.existsSync(resolved + '.ts')) return load(resolved + '.ts')
      return nativeRequire(id)
    }
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    })
    vm.runInNewContext(outputText, { console, ...globals, module, exports: module.exports, require: localRequire }, { filename })
    return module.exports
  }
  return load(entry)
}
