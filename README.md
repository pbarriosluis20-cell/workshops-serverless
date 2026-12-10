# Workshops Serverless

Aplicación serverless en AWS para gestionar talleres de formación profesional.

**Stack:** CloudFront + S3 + WAF · Cognito · API Gateway (REST) · Lambda (Node.js 24)
· DynamoDB · EventBridge + Scheduler · SES · SQS (DLQ) · CloudWatch + X-Ray · AWS CDK
· GitHub Actions.

## Entornos
| Entorno | Rama / disparador | Stacks |
|---------|----------------------------|--------------------|
| dev     | push a `dev`               | `Workshops-dev-*`  |
| prod    | tag `v*` + aprobación      | `Workshops-prod-*` |

## Comandos
```bash
npm ci && npm ci --prefix frontend
npm test # tests unitarios, contrato e infraestructura
npm run front:build # build del frontend
npm run deploy:dev # despliegue manual a dev
```

## Flujo de trabajo Git
`feature/*` → PR a `dev` (deploy automático a dev) → PR `dev` → `main` → tag `vX.Y.Z` (prod).