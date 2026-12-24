const write = (level, scope, message, extra) => {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} [${scope}] ${message}`;
  const out = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  if (extra === undefined) out(line);
  else out(line, extra);
};

export const log = {
  info: (scope, message, extra) => write('info', scope, message, extra),
  warn: (scope, message, extra) => write('warn', scope, message, extra),
  error: (scope, message, extra) => write('error', scope, message, extra),
};
