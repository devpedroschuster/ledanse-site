import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBrPhone, isBrPhone } from '../lib/phone.js';

test('remove +55 e zero inicial em vez de cortar o número', () => {
    for (const value of ['+55 51 99999-1234', '5551999991234', '051999991234', '51 99999-1234', '(51) 99999-1234']) {
        assert.equal(formatBrPhone(value), '(51) 99999-1234', value);
        assert.equal(isBrPhone(value), true, value);
    }
});

test('aceita fixo e DDD 55', () => {
    assert.equal(formatBrPhone('5133334444'), '(51) 3333-4444');
    assert.equal(isBrPhone('(51) 3333-4444'), true);
    assert.equal(isBrPhone('(55) 99999-1234'), true);
});

test('recusa números impossíveis', () => {
    for (const value of ['', '51', '(55) 51999-5986', '(05) 19995-9862', '(51) 89999-1234', undefined]) {
        assert.equal(isBrPhone(value), false, String(value));
    }
});

test('formata tecla a tecla, inclusive com 55 na frente', () => {
    const type = (keys) => [...keys].reduce((value, key) => formatBrPhone(value + key), '');
    assert.equal(type('51999991234'), '(51) 99999-1234');
    assert.equal(type('5551999991234'), '(51) 99999-1234');
    assert.equal(formatBrPhone('(51) '), '51'); // apagar volta ao DDD
});
