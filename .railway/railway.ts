import { defineRailway, github, project, service, volume } from 'railway/iac'

const source = github('shapeshift/revenue-dashboard', { branch: 'main', checkSuites: true })
const sharedWatchPatterns = ['bun.lock', 'package.json', 'tsconfig.json']
const multiRegionConfig = { 'us-west2': { numReplicas: 1 } }

export default defineRailway(() => {
  const cache = volume('revenue-cache', { region: 'us-west2', sizeMB: 1024 })
  const api = service('revenue-api', {
    source,
    volumeMounts: { '/data': cache },
    build: {
      builder: 'RAILPACK',
      buildCommand: 'bun build:backend',
      watchPatterns: [...sharedWatchPatterns, 'apps/revenue-api/**'],
    },
    deploy: {
      startCommand: 'bun apps/revenue-api/dist/server.js',
      restartPolicyType: 'ALWAYS',
      healthcheckPath: '/health',
      healthcheckTimeout: 100,
      multiRegionConfig,
    },
  })

  const dashboard = service('revenue-dashboard', {
    source,
    build: {
      builder: 'RAILPACK',
      buildCommand: 'bun build:frontend',
      watchPatterns: [...sharedWatchPatterns, 'apps/revenue-dashboard/**'],
    },
    deploy: {
      restartPolicyType: 'ALWAYS',
      healthcheckPath: '/',
      multiRegionConfig,
    },
  })

  // railway@3.20.3 types lack `variables`, which the CLI reads; a non-literal skips the excess-property check
  const definition = { variables: { managed: false }, resources: [cache, api, dashboard] }

  return project('revenue-dashboard', definition)
})
