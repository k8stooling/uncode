IMAGE ?= unkernel-selfhost:dev
.PHONY: fetch image run smoke dev clean
fetch:   ## fetch + verify + patch pinned upstream into build/
	./deploy/fetch.sh
image: fetch   ## build the Caddy image (podman or docker)
	$${CONTAINER:-podman} build -t $(IMAGE) .
run:
	-$${CONTAINER:-podman} rm -f uk-site
	$${CONTAINER:-podman} run -d --name uk-site -p 8080:8080 $(IMAGE)
smoke:   ## headless boot test against http://127.0.0.1:8080
	node deploy/smoke.mjs http://127.0.0.1:8080/
dev: fetch   ## hot-reload dev server on :8080 (Node 24 + pnpm)
	cd build/src && pnpm install --frozen-lockfile
	cd build/src/web && KW_KERNEL=$(CURDIR)/build/release/unkernel.wasm KW_DISTROS=$(CURDIR)/build/release KW_WISP=/wisp/ KW_GL=0 KW_VK=0 pnpm dev
clean:
	rm -rf build
