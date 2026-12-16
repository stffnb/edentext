#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
chart="$repo_root/charts/edentext"
workdir=$(mktemp -d)
trap 'rm -rf "$workdir"' EXIT

fail() {
  printf 'FAIL: %s\n' "$1" >&2
  exit 1
}

assert_contains() {
  local file=$1 pattern=$2 description=$3
  grep -Eq -- "$pattern" "$file" || fail "$description"
}

assert_not_contains() {
  local file=$1 pattern=$2 description=$3
  if grep -Eq -- "$pattern" "$file"; then
    fail "$description"
  fi
}

app_version=$(sed -n 's/^appVersion: "\(.*\)"$/\1/p' "$chart/Chart.yaml")
package_version=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$repo_root/package.json")
[ "$app_version" = "v$package_version" ] \
  || fail "Chart.yaml appVersion $app_version does not match package.json version $package_version"

printf '%s\n' 'Linting chart'
helm lint "$chart" --strict

printf '%s\n' 'Rendering default resources'
helm template edentext "$chart" --namespace edentext > "$workdir/default.yaml"
assert_contains "$workdir/default.yaml" '^kind: Deployment$' 'default render has no Deployment'
assert_contains "$workdir/default.yaml" '^kind: Service$' 'default render has no Service'
assert_contains "$workdir/default.yaml" '^kind: ServiceAccount$' 'default render has no ServiceAccount'
assert_contains "$workdir/default.yaml" '^kind: ConfigMap$' 'default render has no nginx ConfigMap'
assert_contains "$workdir/default.yaml" "image: \"ghcr.io/stffnb/edentext:$app_version\"" 'default image does not follow appVersion'
assert_contains "$workdir/default.yaml" 'automountServiceAccountToken: false' 'service account token is mounted by default'
assert_contains "$workdir/default.yaml" 'runAsNonRoot: true' 'pod can run as root by default'
assert_contains "$workdir/default.yaml" 'runAsUser: 101' 'pod does not use the nginx user by default'
assert_contains "$workdir/default.yaml" 'readOnlyRootFilesystem: true' 'container root filesystem is writable by default'
assert_contains "$workdir/default.yaml" 'drop:' 'container does not declare dropped capabilities'
assert_contains "$workdir/default.yaml" '^[[:space:]]+- ALL$' 'container does not drop all capabilities by default'
assert_contains "$workdir/default.yaml" 'containerPort: 8080' 'container does not expose the unprivileged nginx port'
assert_contains "$workdir/default.yaml" 'readinessProbe:' 'default render has no readiness probe'
assert_contains "$workdir/default.yaml" 'livenessProbe:' 'default render has no liveness probe'
assert_not_contains "$workdir/default.yaml" '^kind: Ingress$' 'Ingress is enabled by default'
assert_contains "$workdir/default.yaml" 'include /etc/nginx/conf.d/edentext-text\*\.conf;' 'nginx config does not include the text-file snippet'

printf '%s\n' 'Rendering YAML-coercible label values as strings'
helm template true "$chart" --namespace edentext > "$workdir/coercible-label.yaml"
assert_contains "$workdir/coercible-label.yaml" 'app.kubernetes.io/instance: "true"' 'release name label was not quoted'

printf '%s\n' 'Rendering ingress and TLS settings'
helm template word "$chart" --namespace documents \
  --values "$repo_root/charts/edentext/ci/ingress-values.yaml" \
  > "$workdir/ingress.yaml"
assert_contains "$workdir/ingress.yaml" '^kind: Ingress$' 'enabled Ingress was not rendered'
assert_contains "$workdir/ingress.yaml" 'ingressClassName: "traefik"' 'Ingress class was not rendered as a string'
assert_contains "$workdir/ingress.yaml" 'cert-manager.io/cluster-issuer: "?letsencrypt-prod"?$' 'Ingress annotation was not rendered'
assert_contains "$workdir/ingress.yaml" 'host: "word.example.com"' 'Ingress host was not rendered'
assert_contains "$workdir/ingress.yaml" 'secretName: word-example-com-tls' 'Ingress TLS secret was not rendered'
grep -A1 'name: MAX_CONNS_PER_IP' "$workdir/ingress.yaml" | grep -q 'value: "0"' || fail 'behind the ingress all clients share one connection limit'
grep -A1 'name: MAX_CONNS_PER_IP' "$workdir/default.yaml" | grep -q 'value: "20"' || fail 'the relay has no connection limit per address'

printf '%s\n' 'Rendering an immutable image reference'
digest="sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
helm template edentext "$chart" --namespace edentext \
  --set-string image.digest="$digest" > "$workdir/digest.yaml"
assert_contains "$workdir/digest.yaml" "image: \"ghcr.io/stffnb/edentext:$app_version@$digest\"" 'image digest was not appended to the tagged reference'

printf '%s\n' 'Rendering frame-ancestors'
assert_not_contains "$workdir/default.yaml" 'frame-ancestors' 'frame-ancestors is sent by default'
helm template edentext "$chart" --namespace edentext \
  --set-string frameAncestors="'self' https://app.example.com" > "$workdir/frame.yaml"
assert_contains "$workdir/frame.yaml" "add_header Content-Security-Policy \"frame-ancestors 'self' https://app.example.com\" always;" 'frameAncestors was not rendered'

printf '%s\n' 'Rendering the collaboration relay'
assert_contains "$workdir/default.yaml" 'name: edentext-relay$' 'default render has no relay'
assert_contains "$workdir/default.yaml" "image: \"ghcr.io/stffnb/edentext-relay:$app_version\"" 'relay image does not follow appVersion'
assert_contains "$workdir/default.yaml" 'location /relay' 'nginx does not pass /relay to the relay'
assert_contains "$workdir/default.yaml" 'app.kubernetes.io/name: "edentext-relay"' 'relay pods share the web server selector'
assert_contains "$workdir/default.yaml" 'proxy_set_header X-Real-IP \$remote_addr;' 'nginx does not tell the relay the client address'
assert_contains "$workdir/default.yaml" 'name: TRUST_PROXY' 'the relay does not trust the address nginx passes'
assert_contains "$workdir/default.yaml" 'name: DIALS_PER_MIN' 'the relay has no dial rate per address'
assert_contains "$workdir/default.yaml" 'value: "268435456"' 'the relay has no buffer budget'
assert_not_contains "$workdir/default.yaml" 'set_real_ip_from' 'nginx trusts a forwarded address by default'
assert_not_contains "$workdir/default.yaml" 'ALLOWED_ORIGINS' 'the relay limits origins by default'
helm template edentext "$chart" --namespace edentext \
  --set 'relay.trustedProxies={10.0.0.0/8}' --set 'relay.allowedOrigins={https://docs.example.org,app://edentext}' > "$workdir/relaylimits.yaml"
assert_contains "$workdir/relaylimits.yaml" 'set_real_ip_from 10.0.0.0/8;' 'trusted proxies were not rendered'
assert_contains "$workdir/relaylimits.yaml" 'value: "https://docs.example.org app://edentext"' 'allowed origins were not rendered'
helm template edentext "$chart" --namespace edentext --set relay.enabled=false > "$workdir/norelay.yaml"
assert_not_contains "$workdir/norelay.yaml" 'edentext-relay' 'a disabled relay was rendered'
assert_not_contains "$workdir/norelay.yaml" 'location /relay' 'nginx passes /relay without a relay'

printf '%s\n' 'Rendering AI and dictation presets'
for pattern in 'edentext.config.json' 'initContainers:' 'location /ai/' 'location /stt/'; do
  assert_not_contains "$workdir/default.yaml" "$pattern" "default render has $pattern"
done
helm template edentext "$chart" --namespace edentext \
  --set-string ai.endpoint=https://llm.example.com/v1,ai.model=small-model,dictation.server=https://stt.example.com/v1 \
  --set ai.contextTokens=16384,dictation.locked=true,dictation.webSpeech=false > "$workdir/presets.yaml"
assert_contains "$workdir/presets.yaml" '"endpoint": "https://llm.example.com/v1"' 'AI endpoint preset was not rendered'
assert_contains "$workdir/presets.yaml" '"contextTokens": 16384' 'context size preset was not rendered'
assert_contains "$workdir/presets.yaml" '"locked": true' 'dictation lock was not rendered'
assert_contains "$workdir/presets.yaml" '"webSpeech": false' 'browser recognition switch was not rendered'
assert_contains "$workdir/presets.yaml" 'mountPath: /usr/share/nginx/html/edentext.config.json' 'config file was not mounted'
assert_contains "$workdir/presets.yaml" 'readOnlyRootFilesystem: true' 'config file made the root filesystem writable'
assert_not_contains "$workdir/presets.yaml" 'location /ai/' 'addresses alone rendered a proxy'

helm template edentext "$chart" --namespace edentext \
  --set ai.proxy.enabled=true,dictation.proxy.enabled=true \
  --set-string ai.provider=anthropic,ai.proxy.upstream=https://api.example.com/,ai.proxy.apiKeySecret.name=ai-key \
  --set-string dictation.proxy.upstream=http://speech:8000 > "$workdir/proxy.yaml"
assert_contains "$workdir/proxy.yaml" 'proxy_pass https://api.example.com/;' 'AI proxy upstream was not rendered'
assert_contains "$workdir/proxy.yaml" 'proxy_set_header x-api-key "\$EDENTEXT_AI_KEY";' 'Anthropic key header was not rendered'
assert_contains "$workdir/proxy.yaml" 'proxy_pass http://speech:8000/;' 'speech proxy upstream was not rendered'
assert_contains "$workdir/proxy.yaml" 'proxy_set_header Authorization "";' 'proxy without a key passes the browser header on'
assert_contains "$workdir/proxy.yaml" '"endpoint": "/ai/v1"' 'proxy did not preset its AI address'
assert_contains "$workdir/proxy.yaml" '"server": "/stt/v1"' 'proxy did not preset its speech address'
assert_contains "$workdir/proxy.yaml" 'initContainers:' 'key was not written by an init container'
assert_contains "$workdir/proxy.yaml" 'name: "ai-key"' 'key Secret was not referenced'
assert_contains "$workdir/proxy.yaml" 'medium: Memory' 'rendered nginx.conf is not kept in memory'
assert_not_contains "$workdir/proxy.yaml" 'EDENTEXT_DICTATION_KEY$' 'speech proxy without a Secret asks for a key'

helm template edentext "$chart" --namespace edentext \
  --set dictation.proxy.enabled=true --set-string dictation.proxy.upstream=http://speech:8000 > "$workdir/proxy-nokey.yaml"
assert_contains "$workdir/proxy-nokey.yaml" 'location /stt/' 'speech proxy was not rendered'
assert_not_contains "$workdir/proxy-nokey.yaml" 'initContainers:' 'proxy without a Secret runs an init container'
assert_not_contains "$workdir/proxy-nokey.yaml" 'location /ai/' 'speech proxy rendered an AI proxy'

printf '%s\n' 'Rendering template presets'
assert_not_contains "$workdir/default.yaml" 'mountPath: /usr/share/nginx/html/templates' 'default render mounts a templates volume'
helm template edentext "$chart" --namespace edentext --set templates.builtIn=false,templates.save=false \
  --set-string 'templates.items[0].url=templates/letter.ott,templates.items[0].name.de=Brief,templates.items[0].name.en=Letter' \
  --set-string templates.volume.configMap.name=edentext-templates > "$workdir/templates.yaml"
assert_contains "$workdir/templates.yaml" '"builtIn": false' 'built-in templates switch was not rendered'
assert_contains "$workdir/templates.yaml" '"url": "templates/letter.ott"' 'template entry was not rendered'
assert_contains "$workdir/templates.yaml" '"de": "Brief"' 'localized template name was not rendered'
assert_contains "$workdir/templates.yaml" 'mountPath: /usr/share/nginx/html/templates' 'templates volume was not mounted'
assert_contains "$workdir/templates.yaml" 'name: edentext-templates' 'templates volume source was not rendered'

printf '%s\n' 'Rejecting invalid values'
if helm template edentext "$chart" --set-string 'templates.items[0].url=javascript:alert(1).ott' > /dev/null 2>&1; then
  fail 'a template accepted a script address'
fi
if helm template edentext "$chart" --set-string 'templates.items[0].url=letter.ott,templates.items[0].apiKey=x' > /dev/null 2>&1; then
  fail 'a template accepted an unknown field'
fi
if helm template edentext "$chart" --set replicaCount=0 > /dev/null 2>&1; then
  fail 'replicaCount accepted zero'
fi
if helm template edentext "$chart" --set-string image.digest=not-a-digest > /dev/null 2>&1; then
  fail 'image.digest accepted a malformed digest'
fi
if helm template edentext "$chart" --set podAnnotations.example=true > /dev/null 2>&1; then
  fail 'podAnnotations accepted a non-string value'
fi
if helm template edentext "$chart" --set containerPort=9000 > /dev/null 2>&1; then
  fail 'unsupported containerPort override was accepted'
fi
if helm template edentext "$chart" --set-string 'ingress.hosts[0].paths[0].path=relative' > /dev/null 2>&1; then
  fail 'Ingress accepted a path without a leading slash'
fi
if helm template edentext "$chart" --values "$repo_root/charts/edentext/ci/invalid-selector-label-values.yaml" > /dev/null 2>&1; then
  fail 'podLabels accepted a reserved selector label'
fi

if helm template edentext "$chart" --set relay.maxPeers=-1 > /dev/null 2>&1; then
  fail 'relay.maxPeers accepted a negative count'
fi
if helm template edentext "$chart" --set 'relay.trustedProxies={10.0.0.0/8; allow all}' > /dev/null 2>&1; then
  fail 'relay.trustedProxies accepted an nginx directive'
fi
if helm template edentext "$chart" --set 'relay.allowedOrigins={docs.example.org}' > /dev/null 2>&1; then
  fail 'relay.allowedOrigins accepted an origin without a scheme'
fi
if helm template edentext "$chart" --set ai.proxy.enabled=true > /dev/null 2>&1; then
  fail 'AI proxy accepted no upstream'
fi
if helm template edentext "$chart" --set ai.proxy.enabled=true --set-string 'ai.proxy.upstream=https://a.example/; return 200' > /dev/null 2>&1; then
  fail 'AI proxy upstream accepted an nginx directive'
fi
if helm template edentext "$chart" --set ai.contextTokens=100 > /dev/null 2>&1; then
  fail 'contextTokens accepted a window too small for a request'
fi
if helm template edentext "$chart" --set-string 'frameAncestors=https://a.example; add_header X 1' > /dev/null 2>&1; then
  fail 'frameAncestors accepted an nginx directive'
fi

printf '%s\n' 'Helm chart tests passed'
