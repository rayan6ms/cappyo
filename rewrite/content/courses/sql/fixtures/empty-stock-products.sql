CREATE TABLE products (
  id INTEGER PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  price REAL NOT NULL,
  stock INTEGER NOT NULL
);

INSERT INTO products (id, title, price, stock) VALUES
  (1, 'Dominando SQL', 49.9, 100),
  (2, 'Curso de React Avançado', 89.9, 50),
  (3, 'Modelagem de Banco de Dados', 59.9, 30),
  (4, 'Guia de Índices SQL', 29.9, 15),
  (5, 'Arquitetura de Dados', 119.9, 25),
  (6, 'Apostila Esgotada', 19.9, 0);
