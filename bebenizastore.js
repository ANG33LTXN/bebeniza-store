const express = require('express');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const nodemailer = require('nodemailer');

const app = express();

/* =====================================================
   VALIDACIÓN DE VARIABLES IMPORTANTES
===================================================== */

if (!process.env.STRIPE_SECRET_KEY) {
    console.error("❌ Falta STRIPE_SECRET_KEY en Render");
    process.exit(1);
}

if (!process.env.STRIPE_WEBHOOK_SECRET) {
    console.error("❌ Falta STRIPE_WEBHOOK_SECRET en Render");
    process.exit(1);
}

if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.error("❌ Faltan credenciales de email");
    process.exit(1);
}

/* =====================================================
   WEBHOOK (ANTES de express.json())
===================================================== */

app.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {

    const sig = req.headers['stripe-signature'];
    let event;

    try {
        event = stripe.webhooks.constructEvent(
            req.body,
            sig,
            process.env.STRIPE_WEBHOOK_SECRET
        );
        console.log("✅ Webhook verificado correctamente");
    } catch (err) {
        console.log('❌ Error webhook:', err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    if (event.type === 'checkout.session.completed') {

        const session = event.data.object;
        const orderNumber = "BZ-" + Date.now();
        const telefono = session.customer_details?.phone || "No proporcionado";
        const customerEmail = session.customer_details?.email;

        console.log('🔥 NUEVA COMPRA DETECTADA');
        console.log("📧 Email cliente:", customerEmail);

        if (!customerEmail) {
            console.log("⚠️ No hay email en la sesión, no se enviará correo al cliente.");
        }

        try {

            const lineItems = await stripe.checkout.sessions.listLineItems(
                session.id,
                { expand: ['data.price.product'] }
            );

            let productsHtml = "";

            lineItems.data.forEach(item => {
                const product = item.price.product;
                const image = product.images?.[0] || '';

                productsHtml += `
                <div style="margin-bottom:20px;padding:15px;border:1px solid #eee;border-radius:10px;">
                    ${image ? `<img src="${image}" width="80" style="display:block;margin-bottom:10px;" />` : ''}
                    <strong>${product.name}</strong>
                    <p>Cantidad: ${item.quantity}</p>
                    <p>Precio unitario: $${item.price.unit_amount / 100}</p>
                </div>
                `;
            });

            const transporter = nodemailer.createTransport({
                service: 'gmail',
                auth: {
                    user: process.env.EMAIL_USER,
                    pass: process.env.EMAIL_PASS,
                },
            });

            /* ================= EMAIL PARA TI ================= */

            await transporter.sendMail({
                from: `"Bebeniza Store" <${process.env.EMAIL_USER}>`,
                to: process.env.EMAIL_USER,
                subject: `🛒 Nueva orden ${orderNumber}`,
                html: `
                <h2>🔥 Nueva Compra Recibida</h2>
                <p><strong>Orden:</strong> ${orderNumber}</p>
                <p><strong>Fecha:</strong> ${new Date().toLocaleString()}</p>
                <p><strong>Payment ID:</strong> ${session.payment_intent}</p>
                <p><strong>Email cliente:</strong> ${customerEmail}</p>
                <p><strong>Teléfono:</strong> ${telefono}</p>
                <p><strong>Total:</strong> $${session.amount_total / 100}</p>
                <h3>Productos:</h3>
                ${productsHtml}
                `
            });

            console.log("📩 Email enviado al administrador");

            /* ================= EMAIL PARA CLIENTE ================= */

            if (customerEmail) {
                await transporter.sendMail({
                    from: `"Bebeniza Store" <${process.env.EMAIL_USER}>`,
                    to: customerEmail,
                    subject: `Gracias por tu compra ${orderNumber} 🛍️`,
                    html: `
                    <h2>Gracias por comprar en Bebeniza Store 🎉</h2>
                    <p>Tu orden <strong>${orderNumber}</strong> fue recibida correctamente.</p>
                    <p>Total pagado: <strong>$${session.amount_total / 100}</strong></p>
                    <p>Teléfono registrado: <strong>${telefono}</strong></p>
                    <h3>Productos comprados:</h3>
                    ${productsHtml}
                    <p>Estamos preparando tu pedido 🚀</p>
                    `
                });

                console.log("📩 Email enviado al cliente");
            }

        } catch (emailError) {
            console.error("❌ Error enviando emails:", emailError);
        }
    }

    res.json({ received: true });
});

/* =====================================================
   MIDDLEWARE NORMAL
===================================================== */

app.use(express.json());
app.use(express.static(__dirname));

/* =====================================================
   CHECKOUT SESSION
===================================================== */

app.post('/create-checkout-session', async (req, res) => {

    try {

        const { cart } = req.body;

        if (!cart || cart.length === 0) {
            return res.status(400).json({ error: "Carrito vacío" });
        }

        const line_items = cart.map(item => ({
            price_data: {
                currency: 'usd',
                product_data: {
                    name: item.name,
                    images: [item.image]
                },
                unit_amount: item.price * 100,
            },
            quantity: item.quantity
        }));

        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            line_items,
            mode: 'payment',
            billing_address_collection: 'required',
            phone_number_collection: { enabled: true },
            success_url: `${process.env.BASE_URL}/success.html`,
            cancel_url: `${process.env.BASE_URL}/cancel.html`,
        });

        console.log("🛍️ Sesión creada:", session.id);

        res.json({ url: session.url });

    } catch (error) {
        console.error("❌ Stripe error:", error);
        res.status(500).json({ error: "Error creando sesión" });
    }
});

/* =====================================================
   SERVER
===================================================== */

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`🔥 Servidor corriendo en puerto ${PORT}`);
});