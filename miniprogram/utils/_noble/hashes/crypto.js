'use strict';
// 共享同一份 polyfill 实现（hashes 包内的 crypto 引用）
module.exports = require('../ciphers/crypto.js');
