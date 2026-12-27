// Telefone brasileiro: mesma regra no navegador (src/main.js) e no servidor
// (api/contact.js), para que os dois nunca discordem sobre o que é válido.

// DDD + celular (9 dígitos começando em 9) ou fixo (8 dígitos começando em 2-5).
const BR_PHONE = /^[1-9]{2}(9\d{8}|[2-5]\d{7})$/;

// Só os dígitos, sem o código do país (+55) nem o zero de longa distância.
// Sem isso, "+55 51 99959-8622" era cortado em 11 dígitos e virava outro número.
export const toBrDigits = (value) => {
    let digits = String(value ?? '').replace(/\D/g, '');
    if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2);
    if (digits.length > 11 && digits.startsWith('0')) digits = digits.slice(1);
    return digits.slice(0, 11);
};

export const isBrPhone = (value) => BR_PHONE.test(toBrDigits(value));

// Formata aos poucos, conforme a pessoa digita: (51) 99959-8622 ou (51) 3333-4444.
export const formatBrPhone = (value) => {
    const digits = toBrDigits(value);
    if (digits.length <= 2) return digits;
    const local = digits.slice(2);
    const split = local.length > 8 ? 5 : 4;
    const formatted = local.length > split ? `${local.slice(0, split)}-${local.slice(split)}` : local;
    return `(${digits.slice(0, 2)}) ${formatted}`;
};
