// Testes unitários de normalização de worktrees locais/SSH no worker.
import { assert, test } from 'orca/testing'
import { normalizeLocalWorktree } from './worker'

test('normalizeLocalWorktree(win32): caminho POSIX em /home/ ou /root/ classifica como SSH sem hostId local', () => {
  const homeTree = normalizeLocalWorktree(
    {
      worktreeId: 'folder:c1388898-fc73-492c-b206-14bcba4a067b',
      bot: 'Orca-Dev',
      path: '/home/athos/.orca/bots/orca-dev',
      hostId: 'local'
    },
    'win32',
    'runtime:xeon-123',
    'homelab-backend-tailscale'
  )
  assert.equal(homeTree.hostLabel, 'SSH')
  assert.equal(homeTree.hostId, 'runtime:xeon-123')
  assert.equal(homeTree.hostDetail, 'homelab-backend-tailscale')

  const rootTree = normalizeLocalWorktree(
    {
      worktreeId: 'wt-root',
      bot: 'Infra-Xeon',
      path: '/root/projetos/orca'
    },
    'win32'
  )
  assert.equal(rootTree.hostLabel, 'SSH')
  assert.notEqual(rootTree.hostId, 'local')

  const compositeIdTree = normalizeLocalWorktree(
    {
      worktreeId: 'abc-123::/home/athos/src/team-flow',
      bot: 'Frontend-3D',
      hostId: 'local'
    },
    'win32'
  )
  assert.equal(compositeIdTree.hostLabel, 'SSH')
  assert.equal(compositeIdTree.hostId, undefined)
})

test('normalizeLocalWorktree: preserva Local em caminho Windows no win32 e em /home/ no linux', () => {
  const winLocal = normalizeLocalWorktree(
    {
      worktreeId: 'folder:win-1',
      bot: 'Currículo',
      path: 'C:\\Users\\athos\\.orca\\bots\\curriculo',
      hostId: 'local'
    },
    'win32'
  )
  assert.equal(winLocal.hostLabel, 'Local')
  assert.equal(winLocal.hostId, 'local')

  const linuxLocal = normalizeLocalWorktree(
    {
      worktreeId: 'folder:lin-1',
      bot: 'Orca-Dev',
      path: '/home/athos/.orca/bots/orca-dev',
      hostId: 'local'
    },
    'linux'
  )
  assert.equal(linuxLocal.hostLabel, 'Local')
  assert.equal(linuxLocal.hostId, 'local')
})

test('normalizeLocalWorktree: hostId remoto preserva SSH e hostDetail coerente', () => {
  const remoteHost = normalizeLocalWorktree(
    {
      worktreeId: 'wt-rem',
      bot: 'Repo-Xeon',
      hostId: 'runtime:xeon-1'
    },
    'linux'
  )
  assert.equal(remoteHost.hostLabel, 'SSH')
  assert.equal(remoteHost.hostId, 'runtime:xeon-1')
  assert.equal(remoteHost.hostDetail, 'runtime:xeon-1')
})
