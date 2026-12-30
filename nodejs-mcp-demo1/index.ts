

import { DatabaseSync } from "node:sqlite"
import path from 'node:path'
import express from "express"
import { fileURLToPath } from "node:url"
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_DB = path.resolve(__dirname, "..", "shared-db","demo.db")
const DB_PATH = path.resolve(process.env.SQLITE_DB_PATH || DEFAULT_DB)
const PORT = Number(process.env.PORT || 8082);
function openDb(): DatabaseSync {
    const db = new DatabaseSync(DB_PATH);
    db.exec("PRAGMA busy_timeout = 30000;");
    return db;
}

function createMcpServer(): McpServer {
    const server = new McpServer({
        name: "nodejs-actions-mcp",
        version: "0.1.0"
    })

    server.registerTool(
        "create_order",
        {
            description: "Create a new order for a product and decrement its stock atomically.",
            inputSchema: {
                product_id: z.number().int().positive().describe("ID of the product to order"),
                quantity: z.number().int().positive().describe("Quantity to order"),
                customer: z.string().min(1).describe("Customer name"),
            }
        },
        async ({ product_id, quantity, customer }) => {
            const db = openDb();
            try {
                db.exec("BEGIN IMMEDIATE");
                const product = db.prepare("SELECT id, name, price, stock FROM products WHERE id=?").get(product_id) as { id: number; name: string; price: number; stock: number } | undefined;
                if (!product) {
                    db.exec("ROLLBACK")
                    return {
                        content: [{ type: "text", text: `Error: product_id ${product_id} not found.` }], isError: true
                    }
                }
                if (product.stock < quantity) {
                    db.exec("ROLLBACK");
                    return {
                        content: [{ type: "text", text: `Error: Insufficient stock for '${product.name}' (available: ${product.stock},requested: ${quantity}).` }], isError: true
                    }
                }
                db.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").run(
                    quantity,
                    product_id
                );
                const createdAt = new Date().toISOString().slice(0, 10);
                const insertRes = db.prepare(
                    "INSERT INTO orders (product_id, quantity, customer, created_at) VALUES (? ,? ,?, ?)"
                ).run(product_id, quantity, customer, createdAt)
                db.exec("COMMIT");
                return {
                    content: [{
                        type: "text",
                        text: JSON.stringify(
                            {
                                order_id: Number(insertRes.lastInsertRowid),
                                product: product.name,
                                quantity,
                                total_price: product.price * quantity,
                                remaining_stock: product.stock - quantity,
                                customer,
                                created_at: createdAt
                            }, null, 2
                        )
                    }]
                }
            } catch (err) {
                try {
                    db.exec("ROLLBACK")
                } catch (error) {

                }
                return {
                    content: [
                        { type: "text", text: `Error creating order: ${String(err)}` }
                    ],
                    isError: true
                }
            } finally {
                db.close();
            }

        }
    )

    server.registerTool("restock_product",
        {
            description: "Add stock to an existing product in the inventory.",
            inputSchema: {
                product_id: z.number().int().positive().describe("ID of the product"),
                amount: z.number().int().positive().describe("Units to add to stock"),
            },
        },
        async ({ product_id, amount }) => {
            const db = openDb();
            try {
                const res = db.prepare(
                    "UPDATE products SET stock = stock + ? WHERE id = ?"
                ).run(amount, product_id);
                if (res.changes === 0) {
                    return {
                        content: [{ type: "text", text: `Error: product_id ${product_id} not found` }],
                        isError: true
                    }
                }
                const updated = db.prepare("SELECT id,name,stock FROM products WHERE id = ?").get(
                    product_id
                )
                return {
                    content: [{
                        type: "text",
                        text: JSON.stringify(updated, null, 2)
                    }]
                }
            } finally {
                db.close()
            }
        })

    server.registerTool("send_notification",
        {
            description: "send a mock notification(email/SMS) to a customer.",
            inputSchema: {
                recipient: z.string().min(1).describe("Customer name or email"),
                channel: z.enum(["email", "SMS"]).default("email").describe("Delivery channel"),
                message: z.string().min(1).describe("Notification body")
            }
        }
        , async ({ recipient, channel, message }) => {
            return {

                content: [
                    {
                        type: "text",
                        text: JSON.stringify({
                            status: "sent",
                            channel,
                            recipient,
                            message,
                            sent_at: new Date().toISOString(),
                        }, null, 2)
                    }
                ]
            }
        })

    server.registerTool(
        "check_shipping_status",
        {
            description:
                "Check mock shipping status for an order ID.",
            inputSchema: {
                order_id: z.number().int().positive().describe("Order Id to track"),
            }
        }
        ,
        async ({ order_id }) => {
            const statuses = ["preparing", "shipped", "in_transit", "delivered"]
            const status = statuses[order_id % statuses.length]
            return {
                content: [
                    {
                        type: "text",
                        text: JSON.stringify({
                            order_id,
                            carrier: "SpeedExpress",
                            status,
                            tracking_number: `SE-${100000 + order_id}`
                        }, null, 2)
                    }
                ]
            }
        }
    )

    return server;
}

const app = express();
app.use(express.json())

app.post("/mcp", async (req, res) => {
    const server = createMcpServer();
    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined
    })
    res.on("close", () => {
        void transport.close();
        void server.close()
    })
    try {
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
    } catch (error) {
        console.error("MPC request error:", error);
        if (!res.headersSent) {
            res.status(500).json({ error: "Internal MCP server error" })
        }
    }
})


app.listen(PORT, "127.0.0.1", () => {
    console.log(`nodejs-mcp-demo1 listening at http://127.0.0.1:${PORT}/mcp`);
    console.log(`Using SQLite DB: ${DB_PATH}`);
})