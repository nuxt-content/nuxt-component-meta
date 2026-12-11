import { createCheckerByJson } from "vue-component-meta"
import type { MetaCheckerOptions } from 'vue-component-meta'
import { existsSync, readFileSync } from "fs"
import { dirname, isAbsolute, resolve } from "pathe"
import ts from "typescript"
import { joinURL } from "ufo"

export interface Options {
  rootDir: string
  cache?: boolean
  cacheDir?: string
  checkerOptions?: MetaCheckerOptions
  include?: string[]
}

export function createMetaChecker(opts: Options) {
  const baseUrl = joinURL(opts.rootDir, '.nuxt');
  let paths: Record<string, string[]> | undefined = undefined;
  try {
    const appTsconfig = JSON.parse(readFileSync(joinURL(baseUrl, 'tsconfig.app.json'), 'utf8'));
    const sharedTsconfig = JSON.parse(readFileSync(joinURL(baseUrl, 'tsconfig.shared.json'), 'utf8'));
    const generatedPaths = pickExistingPaths(baseUrl, {
      ...appTsconfig.compilerOptions.paths,
      ...sharedTsconfig.compilerOptions.paths,
    })
    if (Object.keys(generatedPaths).length) {
      // Aliases replace (and never merge with) the ones inherited through `extends`, so the
      // project aliases are added back before the ones generated in `.nuxt`.
      paths = { ...readInheritedPaths(opts.rootDir), ...generatedPaths }
    }
  } catch {
    // Failed to load tsconfig.app.json or tsconfig.shared.json, ignore
  }
  return createCheckerByJson(
    opts.rootDir,
    {
      extends: `${opts.rootDir}/tsconfig.json`,
      skipLibCheck: true,
      include: opts.include?.map((path) => {
        const ext = path.split('.').pop()!
        return ['vue', 'ts', 'tsx', 'js', 'jsx'].includes(ext)
          ? tryResolveTypesDeclaration(path)
          : `${path}/**/*`
      }),
      exclude: [],
      ...(paths ? { compilerOptions: { baseUrl, paths } } : {})
    },
    opts.checkerOptions || {
      forceUseTs: true,
      schema: true  // Enable schema expansion by default
    }
  )
}

const MODULE_EXTENSIONS = ['.d.ts', '.ts', '.mts', '.tsx', '.js', '.mjs', '.jsx']

/**
 * Keep the generated aliases that still resolve, e.g. drop `#imports` when the `.nuxt` of a
 * previous Nuxt run points it to a temporary directory that has been removed since. Targets
 * are made absolute so they keep resolving against `baseUrl`.
 */
function pickExistingPaths(baseUrl: string, paths: Record<string, string[] | string> = {}) {
  const existingPaths: Record<string, string[]> = {}
  for (const [alias, targets] of Object.entries(paths)) {
    const existingTargets = (Array.isArray(targets) ? targets : [targets])
      .map(target => isAbsolute(target) ? target : resolve(baseUrl, target))
      .filter(target => targetExists(target))
    if (existingTargets.length) {
      existingPaths[alias] = existingTargets
    }
  }
  return existingPaths
}

function targetExists(target: string) {
  const wildcardIndex = target.indexOf('*')
  if (wildcardIndex !== -1) {
    // A wildcard maps a directory, e.g. `~/*` -> `<rootDir>/app/*`
    return existsSync(dirname(target.slice(0, wildcardIndex)))
  }
  return existsSync(target) || MODULE_EXTENSIONS.some(extension => existsSync(`${target}${extension}`))
}

/**
 * Read the aliases the project `tsconfig.json` inherits through `extends`, as absolute paths
 * because TypeScript resolves them relative to the tsconfig that declared them.
 */
function readInheritedPaths(rootDir: string) {
  const config = ts.readConfigFile(resolve(rootDir, 'tsconfig.json'), ts.sys.readFile)
  if (config.error || !config.config) {
    return {}
  }
  const { options } = ts.parseJsonConfigFileContent(
    config.config,
    // Only the compiler options are needed, skip enumerating the project files
    { ...ts.sys, readDirectory: () => [] },
    rootDir
  )
  if (!options.paths) {
    return {}
  }
  // TypeScript keeps the directory of the tsconfig declaring the aliases around, as they are
  // relative to it rather than to `baseUrl`
  const inheritedBase = (options as { pathsBasePath?: string }).pathsBasePath || options.baseUrl || rootDir
  return Object.fromEntries(
    Object.entries(options.paths).map(([alias, targets]) => [
      alias,
      targets.map(target => isAbsolute(target) ? target : resolve(inheritedBase, target))
    ])
  ) as Record<string, string[]>
}

export function tryResolveTypesDeclaration(fullPath: string): string {
  // Check if the component is in node_modules and adjust configuration accordingly
  const isNodeModule = fullPath.includes('node_modules')
  
  // For node_modules components, try to find the TypeScript declaration file first
  let resolvedPath = fullPath
  if (isNodeModule && fullPath.endsWith('.vue')) {
    // Try different TypeScript declaration file patterns
    const patterns = [
      fullPath.replace('.vue', '.d.vue.ts'),
      fullPath.replace('.vue', '.vue.d.ts'),
      fullPath.replace('.vue', '.d.ts')
    ]
    
    for (const pattern of patterns) {
      if (existsSync(pattern)) {
        resolvedPath = pattern
        break
      }
    }
  }

  return resolvedPath
}
