const http = require('http');
const payload = JSON.stringify({ outcome: 'APPROVED' });
const options = {
  hostname: 'localhost',
  port: 3000,
  path: '/api/v1/payments/cb9a0faf-d65e-437f-bf28-e0eefdf4360f/simulate',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json'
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