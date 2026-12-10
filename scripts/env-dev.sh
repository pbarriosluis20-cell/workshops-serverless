#!/usr/bin/env bash
# Uso: source scripts/env-dev.sh   (carga variables útiles del entorno dev)
out() {
  aws cloudformation describe-stacks --stack-name "$1" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue" --output text 2>/dev/null
}
export POOL_ID=$(out Workshops-dev-Auth UserPoolId)
export CLIENT_ID=$(out Workshops-dev-Auth UserPoolClientId)
export API=$(out Workshops-dev-Api ApiUrl)
export SITE=$(out Workshops-dev-Front SiteUrl)
echo "POOL_ID=$POOL_ID  CLIENT_ID=$CLIENT_ID"
echo "API=$API"
echo "SITE=$SITE"
