const http = require('http');
const payload = JSON.stringify({ amountInCents: 4990, description: 'Pagamento para simular' });
const options = {
  hostname: 'localhost',
  port: 3000,
  path: '/api/v1/payments',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Idempotency-Key': 'test-06-manual'
  }
};
const req = http.request(options, (res) => {
  let data = '';
  res.on('data', (chunk) => data += chunk);
  res.on('end', () => {
    console.log('STATUS:', res.statusCode);
    console.log('BODY:', data);
  });
});
req.write(payload);
req.end();