// Testes unitários de normalização de worktrees locais/SSH no worker.
import { assert, test } from 'orca/testing'
import { normalizeLocalWorktree, resolveEffectiveTargetEnvironment } from './worker'

test('normalizeLocalWorktree(win32): caminho POSIX em /home/ ou /root/ classifica como SSH sem hostId local', () => {
  const homeTree = normalizeLocalWorktree(
    {
      worktreeId: 'folder:00000000-0000-4000-8000-000000000014',
      bot: 'Dev Bot',
      path: '/home/user/.orca/bots/dev-bot',
      hostId: 'local'
    },
    'win32',
    'runtime:remote-123',
    'paired-env'
  )
  assert.equal(homeTree.hostLabel, 'SSH')
  assert.equal(homeTree.hostId, 'runtime:remote-123')
  assert.equal(homeTree.hostDetail, 'paired-env')

  const rootTree = normalizeLocalWorktree(
    {
      worktreeId: 'wt-root',
      bot: 'Infra Bot',
      path: '/root/projetos/orca'
    },
    'win32'
  )
  assert.equal(rootTree.hostLabel, 'SSH')
  assert.notEqual(rootTree.hostId, 'local')

  const compositeIdTree = normalizeLocalWorktree(
    {
      worktreeId: 'abc-123::/home/user/src/team-flow',
      bot: 'Frontend Bot',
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
      bot: 'Profile Bot',
      path: 'C:\\Users\\user\\.orca\\bots\\profileBot',
      hostId: 'local'
    },
    'win32'
  )
  assert.equal(winLocal.hostLabel, 'Local')
  assert.equal(winLocal.hostId, 'local')

  const linuxLocal = normalizeLocalWorktree(
    {
      worktreeId: 'folder:lin-1',
      bot: 'Dev Bot',
      path: '/home/user/.orca/bots/dev-bot',
      hostId: 'local'
    },
    'linux'
  )
  assert.equal(linuxLocal.hostLabel, 'Local')
  assert.equal(linuxLocal.hostId, 'local')
})

test('targetEnvironment do overlay ativa remoto só quando o setting está vazio e local explícito vence', () => {
  assert.equal(resolveEffectiveTargetEnvironment('', 'my-remote-host'), 'my-remote-host')
  assert.equal(resolveEffectiveTargetEnvironment('   ', '  my-remote-host  '), 'my-remote-host')
  assert.equal(resolveEffectiveTargetEnvironment('local', 'my-remote-host'), 'local')
  assert.equal(resolveEffectiveTargetEnvironment(' local ', 'my-remote-host'), 'local')
  assert.equal(resolveEffectiveTargetEnvironment('paired-env', 'my-remote-host'), 'paired-env')
  assert.equal(resolveEffectiveTargetEnvironment('', undefined), '')
  assert.equal(resolveEffectiveTargetEnvironment('', '   '), '')
})

test('normalizeLocalWorktree: hostId remoto preserva SSH e hostDetail coerente', () => {
  const remoteHost = normalizeLocalWorktree(
    {
      worktreeId: 'wt-rem',
      bot: 'Repo Bot',
      hostId: 'runtime:remote-1'
    },
    'linux'
  )
  assert.equal(remoteHost.hostLabel, 'SSH')
  assert.equal(remoteHost.hostId, 'runtime:remote-1')
  assert.equal(remoteHost.hostDetail, 'runtime:remote-1')
})
