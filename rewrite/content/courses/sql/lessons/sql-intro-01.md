## Estrutura de uma consulta SQL

Para ler dados de um banco relacional, combinamos três cláusulas principais:

- **`SELECT`** escolhe quais colunas aparecem no resultado.
- **`FROM`** informa qual tabela será consultada.
- **`WHERE`** filtra apenas as linhas que atendem à condição.

```sql
SELECT name, email
FROM users
WHERE active = true;
```

## Banco de prática desta lição

Cada execução inicia um banco SQLite novo em memória com a tabela `users` (`id`, `name`, `email`, `active`), além de `products` e `orders`. Em SQLite, `true` equivale a `1` e `false` equivale a `0`.

## Exemplo resolvido

Para listar apenas os nomes dos usuários inativos na tabela `users`:

```sql
SELECT name
FROM users
WHERE active = false;
```

A consulta projeta apenas a coluna `name` e mantém somente os registros em que `active` é falso (`Carlos Oliveira` e `Pedro Santos`).
