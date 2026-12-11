"""Создать учебный ZIP из разрешённых файлов без конфигурации и данных."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parent.parent
files = ["package.json", "package-lock.json", "prisma.config.ts", "tsconfig.json", "Dockerfile", "docker-compose.yml", ".dockerignore", ".env.example", "CHANGELOG.md"]
with ZipFile(root / "academic-release.zip", "w", ZIP_DEFLATED) as archive:
    readme = (root / "README.md").read_text().split("## Историческая документация проекта")[0]
    archive.writestr("README.md", readme)
    for name in files:
        archive.write(root / name, name)
    for directory in ("src", "prisma", "deploy"):
        for path in (root / directory).rglob("*"):
            if path.is_file() and "generated" not in path.parts:
                archive.write(path, path.relative_to(root))
    for name in ("docker-entrypoint.sh", "migrate.ts", "check-widget-size.ts", "web-dev.ts", "dev-confirm-login.ts"):
        archive.write(root / "scripts" / name, "scripts/" + name)
