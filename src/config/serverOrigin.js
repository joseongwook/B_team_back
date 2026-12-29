const defaultOrigin = 'https://port-0-coupangdatabase-my8b1r176661a966.sel3.cloudtype.app';

module.exports = (process.env.SERVER_ORIGIN || defaultOrigin).replace(/\/+$/, '');
