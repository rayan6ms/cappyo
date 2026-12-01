## Quando usar `const` e `let`

Em JavaScript, você escolhe a declaração conforme o comportamento do valor ao longo do programa:

- Use **`const`** quando o nome receber um valor fixo que não será reatribuído.
- Use **`let`** quando precisar atualizar o valor guardado, como em um contador.

```javascript
const capacidadeDaSala = 20;
let inscritos = 12;

inscritos = inscritos + 3;
```

## Exemplo resolvido

Imagine uma oficina com `capacidade` lugares e `confirmados` participantes. Para calcular quantos lugares continuam disponíveis, subtraímos as confirmações do total:

```javascript
function calcularVagas(capacidade, confirmados) {
  const vagas = capacidade - confirmados;
  return vagas;
}

calcularVagas(20, 15); // 5
```

Como `vagas` recebe o resultado apenas uma vez dentro da função, `const` deixa claro que o valor não muda antes do `return`.
