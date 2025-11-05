require('dotenv').config();
const express = require('express');
const cors = require('cors');
const dns = require('dns');
const { Client } = require('pg');

const app = express();

// PostgreSQL client
const client = new Client({
  user: process.env.DATABASE_USER,
  host: process.env.DATABASE_HOST,
  database: process.env.DATABASE_NAME,
  password: process.env.DATABASE_PASSWORD,
  port: process.env.DATABASE_PORT,
});

client.connect()
  .then(() => console.log('Connected to PostgreSQL'))
  .catch(err => console.error('Database connection error:', err.stack));

const createTableQuery = `
  CREATE TABLE IF NOT EXISTS urls (
    id SERIAL PRIMARY KEY,
    original_url TEXT NOT NULL,
    short_url INTEGER NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );
`;

// Create table
client.query(createTableQuery)
  .then(() => console.log('Table created or already exists'))
  .catch(err => console.error('Error creating table:', err));

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/public', express.static(`${process.cwd()}/public`));

// Home route
app.get('/', (req, res) => {
  res.sendFile(process.cwd() + '/views/index.html');
});

// POST endpoint to shorten URL
app.post('/api/shorturl', async (req, res) => {
  const { url } = req.body;
  if (!url) return res.json({ error: 'invalid url' });

  // Validate URL format - must start with http:// or https://
  const urlRegex = /^https?:\/\/.+/;
  if (!urlRegex.test(url)) {
    return res.json({ error: 'invalid url' });
  }

  // Parse and validate URL
  let hostname;
  try {
    const parsedUrl = new URL(url);
    hostname = parsedUrl.hostname;
    
    // Ensure it's http or https protocol only
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return res.json({ error: 'invalid url' });
    }
  } catch (err) {
    return res.json({ error: 'invalid url' });
  }

  // Check if hostname resolves via DNS
  dns.lookup(hostname, async (err) => {
    if (err) return res.json({ error: 'invalid url' });

    try {
      // Check if URL already exists
      const existing = await client.query(
        'SELECT short_url FROM urls WHERE original_url = $1',
        [url]
      );
      if (existing.rows.length > 0) {
        return res.json({ original_url: url, short_url: existing.rows[0].short_url });
      }

      // Insert new URL
      const maxShort = await client.query('SELECT MAX(short_url) FROM urls');
      const shortUrl = (maxShort.rows[0].max || 0) + 1;

      await client.query(
        'INSERT INTO urls (original_url, short_url) VALUES ($1, $2)',
        [url, shortUrl]
      );

      res.json({ original_url: url, short_url: shortUrl });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Server error' });
    }
  });
});

// GET endpoint to redirect
app.get('/api/shorturl/:short', async (req, res) => {
  const short = parseInt(req.params.short);
  try {
    const result = await client.query(
      'SELECT original_url FROM urls WHERE short_url = $1',
      [short]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'URL not found' });

    res.redirect(result.rows[0].original_url);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Start server
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Listening on port ${port}`));