import { afterEach, describe, expect, test } from 'vitest'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'pathe'
import { getComponentMeta } from '../src/parser'

const rootDir = join(import.meta.dirname, '.tmp/checker-aliases')

interface Project {
  extendPlayground?: boolean
  nuxtPaths?: Record<string, string[]>
  nuxtFiles?: Record<string, string>
  components?: Record<string, string>
}

/**
 * Write a project whose components all import `defineComponent` from the given module and
 * expose a `title` prop, so the parsed props tell whether that import was resolved.
 */
function writeProject(options: Project = {}) {
  rmSync(rootDir, { recursive: true, force: true })
  mkdirSync(join(rootDir, 'components'), { recursive: true })
  writeFileSync(join(rootDir, 'tsconfig.json'), JSON.stringify(
    options.extendPlayground ? { extends: '../../../playground/.nuxt/tsconfig.json' } : {}
  ))
  for (const [name, importedFrom] of Object.entries(options.components || {})) {
    writeFileSync(join(rootDir, `components/${name}.vue`), `<script lang="ts">
import { defineComponent } from '${importedFrom}'

export default defineComponent({
  props: {
    title: { type: String, default: '' }
  }
})
</script>
`)
  }
  if (options.nuxtPaths) {
    mkdirSync(join(rootDir, '.nuxt'), { recursive: true })
    writeFileSync(join(rootDir, '.nuxt/tsconfig.app.json'), JSON.stringify({
      compilerOptions: { paths: options.nuxtPaths }
    }))
    writeFileSync(join(rootDir, '.nuxt/tsconfig.shared.json'), JSON.stringify({
      compilerOptions: { paths: {} }
    }))
  }
  for (const [file, content] of Object.entries(options.nuxtFiles || {})) {
    mkdirSync(join(rootDir, '.nuxt'), { recursive: true })
    writeFileSync(join(rootDir, '.nuxt', file), content)
  }
}

function propNames(component: string) {
  return getComponentMeta(`components/${component}.vue`, { rootDir }).props.map(prop => prop.name)
}

describe('meta checker aliases', () => {
  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true })
  })

  test('resolves aliases inherited from the project tsconfig', { timeout: 20000 }, () => {
    writeProject({
      extendPlayground: true,
      components: { Card: '#imports' }
    })

    expect(propNames('Card')).toEqual(['title'])
  })

  test('resolves aliases generated in .nuxt', { timeout: 20000 }, () => {
    writeProject({
      nuxtPaths: { '#custom': ['./custom'] },
      nuxtFiles: { 'custom.d.ts': 'export { defineComponent } from \'vue\'\n' },
      components: { Card: '#custom' }
    })

    expect(propNames('Card')).toEqual(['title'])
  })

  test('keeps valid generated aliases and falls back for stale ones', { timeout: 20000 }, () => {
    // A `.nuxt` left behind by a previous Nuxt run: `#imports` points to a temporary directory
    // that has been removed since and `#shared` to a directory that never existed, while
    // `#custom` is still valid.
    writeProject({
      extendPlayground: true,
      nuxtPaths: {
        '#custom': ['./custom'],
        '#imports': ['./test/removed/imports'],
        '#shared': ['../shared']
      },
      nuxtFiles: { 'custom.d.ts': 'export { defineComponent } from \'vue\'\n' },
      components: { Generated: '#custom', Inherited: '#imports' }
    })

    expect(propNames('Generated')).toEqual(['title'])
    expect(propNames('Inherited')).toEqual(['title'])
  })
})
