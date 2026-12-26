.PHONY: run tidy migrate-up docker-up docker-down docker-logs up web-install web-dev web-build

run:
	go run ./cmd/reid-api

tidy:
	go mod tidy

docker-up:
	docker compose up -d

docker-down:
	docker compose down

docker-logs:
	docker compose logs -f api postgres redis

up:
	docker compose up -d postgres redis api
	cd web && npm run dev

migrate-up:
	@echo "Установите migrate: https://github.com/golang-migrate/migrate — затем:"
	@echo "migrate -path migrations -database \"$$DATABASE_URL\" up"

web-install:
	cd web && npm install

web-dev:
	cd web && npm run dev

web-build:
	cd web && npm run build
