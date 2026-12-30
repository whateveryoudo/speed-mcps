import sqlite3

from pathlib import Path

DB_PATH = Path(__file__).resolve().parent / "demo.db"


def init_db() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        _ = conn.executescript(
            """
                DROP TABLE IF EXISTS orders;
                DROP TABLE IF EXISTS products;

                CREATE TABLE products(
                    id INTEGER  PRIMARY KEY,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    price REAL NOT NULL,
                    stock INTEGER NOT NULL
                );
                CREATE TABLE orders(
                    id INTEGER  PRIMARY KEY,
                    product_id INTEGER NOT NULL,
                    quantity INTEGER NOT NULL,
                    customer TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (product_id) REFERENCES products(id)
                );

                INSERT INTO products (name, category, price, stock) VALUES
                    ('Mechanical Keyboard', 'Hardware', 129.0, 25),
                    ('USB-C Hub', 'Hardware', 49.5, 60),
                    ('Python Cookbook', 'Books', 59.0, 15),
                    ('Noise Cancelling Headphones', 'Audio', 299.0, 10);
            
                INSERT INTO orders (product_id, quantity, customer, created_at) VALUES
                    (1, 2, 'Alice', '2026-12-20'),
                    (2, 1, 'Bob', '2026-12-21'),
                    (1, 1, 'Charlie', '2026-12-22'),
                    (4, 1, 'Alice', '2026-12-25');
            """
        )
    print(f"Initialized database at {DB_PATH}")


if __name__ == "__main__":
    init_db()
