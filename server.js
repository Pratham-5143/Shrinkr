require('dotenv').config();
const app = require('./src');

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Shrinkr is running on port ${port}.`);
});
