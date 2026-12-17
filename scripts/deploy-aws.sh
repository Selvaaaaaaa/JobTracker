#!/usr/bin/env bash
set -euo pipefail

: "${TARGET:?}" "${AWS_ROLE_ARN:?}" "${AWS_EXPECTED_ACCOUNT_ID:?}" "${JOBTRACKER_CFN_ROLE:?}"
: "${JOBTRACKER_ARTIFACT_BUCKET:?}" "${JOBTRACKER_AUTH_PREFIX:?}" "${JOBTRACKER_APPROVED_SHA:?}"
test "${GITHUB_SHA:?}" = "$JOBTRACKER_APPROVED_SHA"
test "${GITHUB_REF:?}" = refs/heads/main
test "${AWS_REGION:?}" = ap-south-1
case "$TARGET" in development|production) ;; *) exit 1 ;; esac

scratch=$(mktemp -d)
trap 'rm -r -- "$scratch"' EXIT
umask 077
export AWS_WEB_IDENTITY_TOKEN_FILE="$scratch/oidc.jwt"
export AWS_ROLE_SESSION_NAME="jobtracker-$GITHUB_RUN_ID"
export AWS_PAGER=
curl --silent --show-error --fail -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
  "${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=sts.amazonaws.com" | jq -er '.value' > "$AWS_WEB_IDENTITY_TOKEN_FILE"

test "$(aws sts get-caller-identity --query Account --output text)" = "$AWS_EXPECTED_ACCOUNT_ID"
aws freetier get-account-plan-state --region us-east-1 |
  jq -e '.accountPlanType == "FREE" and .accountPlanStatus == "ACTIVE" and .accountPlanRemainingCredits.amount > 0' >/dev/null

hosting_stack="jobtracker-$TARGET-hosting"
backend_stack="jobtracker-$TARGET-api"
existing_backend=$(aws cloudformation list-stacks \
  --query "StackSummaries[?StackName=='$backend_stack' && StackStatus!='DELETE_COMPLETE'] | length(@)" --output text)
expected_policy=$(jq -cS . infra/stack-policy.json)
if [[ "$existing_backend" != 0 ]]; then
  installed_policy=$(aws cloudformation get-stack-policy --stack-name "$backend_stack" \
    --query StackPolicyBody --output text | jq -cS .)
  if [[ "$installed_policy" != "$expected_policy" ]]; then
    printf 'Review and install the approved stack policy before updating the data stack.\n' >&2
    exit 1
  fi
fi
output() {
  aws cloudformation describe-stacks --stack-name "$1" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue | [0]" --output text
}

aws cloudformation deploy --stack-name "$hosting_stack" --template-file infra/hosting.yaml \
  --role-arn "$JOBTRACKER_CFN_ROLE" --parameter-overrides "Environment=$TARGET" --no-fail-on-empty-changeset
frontend=$(output "$hosting_stack" FrontendOrigin)
amplify=$(output "$hosting_stack" AmplifyAppId)
test -n "$frontend" && test "$frontend" != None && test -n "$amplify" && test "$amplify" != None

npm run build:api
sam deploy --template-file template.yaml --stack-name "$backend_stack" \
  --s3-bucket "$JOBTRACKER_ARTIFACT_BUCKET" --s3-prefix "jobtracker/$TARGET/$GITHUB_SHA" \
  --role-arn "$JOBTRACKER_CFN_ROLE" --capabilities CAPABILITY_IAM \
  --parameter-overrides "Environment=$TARGET" "FrontendOrigin=$frontend" "AuthDomainPrefix=$JOBTRACKER_AUTH_PREFIX" \
  --no-fail-on-empty-changeset --no-confirm-changeset
if [[ "$existing_backend" == 0 ]]; then
  aws cloudformation set-stack-policy --stack-name "$backend_stack" --stack-policy-body file://infra/stack-policy.json
fi

VITE_API_ORIGIN=$(output "$backend_stack" ApiOrigin)
VITE_COGNITO_ISSUER=$(output "$backend_stack" CognitoIssuer)
VITE_COGNITO_DOMAIN=$(output "$backend_stack" CognitoDomain)
VITE_COGNITO_CLIENT_ID=$(output "$backend_stack" CognitoClientId)
export VITE_API_ORIGIN VITE_COGNITO_ISSUER VITE_COGNITO_DOMAIN VITE_COGNITO_CLIENT_ID
[[ "$VITE_API_ORIGIN" == https://* && "$VITE_COGNITO_ISSUER" == https://* && "$VITE_COGNITO_DOMAIN" == https://* ]]
[[ "$VITE_COGNITO_CLIENT_ID" =~ ^[a-z0-9]+$ && "$VITE_COGNITO_CLIENT_ID" != None ]]
npm run build
node tests/build-check.mjs
mkdir -p "$scratch/site/app"
cp -r client/dist/. "$scratch/site/app/"
(cd "$scratch/site" && zip -q -r "$scratch/site.zip" app)
aws amplify create-deployment --app-id "$amplify" --branch-name "$TARGET" > "$scratch/deployment.json"
job=$(jq -er '.jobId' "$scratch/deployment.json")
upload=$(jq -er '.zipUploadUrl' "$scratch/deployment.json")
printf 'url = "%s"\n' "$upload" | curl --config - --fail --silent --output /dev/null --upload-file "$scratch/site.zip"
aws amplify start-deployment --app-id "$amplify" --branch-name "$TARGET" --job-id "$job" >/dev/null
for attempt in {1..45}; do
  state=$(aws amplify get-job --app-id "$amplify" --branch-name "$TARGET" --job-id "$job" --query job.summary.status --output text)
  case "$state" in
    SUCCEED) printf 'Hosted release verified by Amplify. Live application checks are pending.\n'; exit 0 ;;
    FAILED|CANCELLED) printf 'Amplify release did not succeed.\n' >&2; exit 1 ;;
  esac
  sleep 10
done
printf 'Amplify job status could not be confirmed.\n' >&2
exit 1
