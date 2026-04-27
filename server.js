const express = require('express');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

app.get('/api/config', (_req, res) => {
  res.json({
    nodeDepart: process.env.NODE_DEPART || null,
  });
});

app.use(express.static(PUBLIC_DIR, {
  extensions: ['html']
}));

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    nodeDepart: process.env.NODE_DEPART || null,
  });
});

app.listen(PORT, () => {
  console.log(`Indoor navigation app running on http://localhost:${PORT}`);
  if (process.env.NODE_DEPART) {
    console.log(`Fixed departure node: ${process.env.NODE_DEPART}`);
  }
});
