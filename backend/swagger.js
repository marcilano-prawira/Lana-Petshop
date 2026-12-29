import swaggerAutogen from 'swagger-autogen';

const doc = {
  info: {
    title: 'Dokumentasi API Lana Petshop',
    description: 'Dokumentasi otomatis backend Express.js',
  },
  host: 'localhost:3000',
  schemes: ['http'],
};

const outputFile = './swagger-output.json';
const endpointsFiles = ['./src/app.js'];

swaggerAutogen()(outputFile, endpointsFiles, doc);
