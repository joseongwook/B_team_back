const defaultOrigin = 'https://port-0-coupang-backend-my6qh2zb917771d0.sel3.cloudtype.app';

module.exports = (process.env.SERVER_ORIGIN || defaultOrigin).replace(/\/+$/, '');
