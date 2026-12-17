import { createError, defineEventHandler } from 'nuxt/server'
import { pascalCase } from 'scule'
// @ts-expect-error - Not resolve from tsconfig
import components from '#nuxt-component-meta/nitro'

export default defineEventHandler((event) => {
  // TODO: Replace via downstream config
  event.res.headers.set('Access-Control-Allow-Origin', '*')

  // Nitro v2 keys the optional param as `component?`, Nitro v3 as `component`
  const params = event.context.params || {}
  const componentName = (params.component || params['component?'] || '').replace(/\.json$/, '')

  if (componentName) {
    const meta = components[pascalCase(componentName)]
    if (!meta) {
      throw createError({
        status: 404,
        statusText: 'Components not found!',
        data: {
          description: 'Please make sure you are looking for correct component'
        }
      })
    }

    return meta
  }

  return components
})
