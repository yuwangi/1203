import log from 'loglevel';

// Use 'debug' level in development and 'warn' in production
const level = (typeof process !== 'undefined' && process.env.NODE_ENV === 'production') ? 'warn' : 'debug';
log.setLevel(level);

export default log;
