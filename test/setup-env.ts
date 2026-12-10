process.env.AWS_REGION = 'us-east-1';
process.env.TABLE_NAME = 'test-table';
process.env.EVENT_BUS_NAME = 'test-bus';
process.env.ASSETS_BUCKET = 'test-bucket';
process.env.POWERTOOLS_SERVICE_NAME = 'workshops-test';
process.env.POWERTOOLS_TRACE_ENABLED = 'false'; // sin X-Ray en tests
process.env.POWERTOOLS_LOG_LEVEL = 'SILENT';    // sin ruido en la consola
