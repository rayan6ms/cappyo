PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id INTEGER PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  active INTEGER NOT NULL
);

CREATE TABLE products (
  id INTEGER PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  price REAL NOT NULL,
  stock INTEGER NOT NULL
);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  total REAL NOT NULL,
  created_at TEXT NOT NULL
);

INSERT INTO users (id, name, email, active) VALUES
  (1, 'João Silva', 'joao@example.com', 1),
  (2, 'Maria Souza', 'maria@example.com', 1),
  (3, 'Carlos Oliveira', 'carlos@example.com', 0),
  (4, 'Ana Costa', 'ana@example.com', 1),
  (5, 'Pedro Santos', 'pedro@example.com', 0);

INSERT INTO products (id, title, price, stock) VALUES
  (1, 'Dominando SQL', 49.9, 100),
  (2, 'Curso de React Avançado', 89.9, 50),
  (3, 'Modelagem de Banco de Dados', 59.9, 30),
  (4, 'Guia de Índices SQL', 29.9, 15),
  (5, 'Arquitetura de Dados', 119.9, 25);

INSERT INTO orders (id, user_id, product_id, total, created_at) VALUES
  (101, 1, 1, 150.5, '2026-01-10'),
  (102, 2, 2, 89.9, '2026-01-12'),
  (103, 1, 3, 230.0, '2026-01-15'),
  (104, 4, 1, 45.0, '2026-01-18');
