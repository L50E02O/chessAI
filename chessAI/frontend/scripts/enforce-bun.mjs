const userAgent = process.env.npm_config_user_agent || ''
const execPath = process.env.npm_execpath || ''

const isBun =
  Boolean(process.versions && process.versions.bun) ||
  /\bbun\b/i.test(userAgent) ||
  execPath.toLowerCase().includes('bun')

if (!isBun) {
  const detected = userAgent.split(' ')[0] || execPath || 'an unsupported package manager'
  console.error(
    `\n[ChessAI] This project is locked to Bun (detected: ${detected}).\n` +
      'Please use "bun install" instead of npm, yarn, or pnpm.\n' +
      'Install Bun from https://bun.sh\n'
  )
  process.exit(1)
}
