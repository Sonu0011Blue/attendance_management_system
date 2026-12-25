<?php
declare(strict_types=1);

namespace Ams;

use DateTimeImmutable;
use DateTimeZone;
use PDO;

/** Thin PDO layer over the schema owned by Django's migrations (SQLite in development, PostgreSQL in production). */
final class Db
{
    private static ?PDO $pdo = null;
    private static bool $pg = false;
    private static int $depth = 0;

    public static function pdo(): PDO
    {
        if (self::$pdo !== null) {
            return self::$pdo;
        }
        $options = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ];
        $url = Config::get('DATABASE_URL');
        if (preg_match('#^postgres(ql)?://#', $url)) {
            $p = parse_url($url);
            $dsn = sprintf('pgsql:host=%s;port=%d;dbname=%s', $p['host'], $p['port'] ?? 5432, ltrim($p['path'], '/'));
            self::$pdo = new PDO($dsn, urldecode($p['user'] ?? ''), urldecode($p['pass'] ?? ''), $options);
            self::$pg = true;
            self::$pdo->exec("SET TIME ZONE 'UTC'");
            return self::$pdo;
        }
        $path = Config::get('SQLITE_PATH');
        if ($path === '' || !is_file($path)) {
            throw new \RuntimeException('Set DATABASE_URL, or SQLITE_PATH to an existing migrated database.');
        }
        if (basename($path) === 'db.sqlite3') {
            throw new \RuntimeException('Refusing to open the protected baseline database db.sqlite3.');
        }
        self::$pdo = new PDO('sqlite:' . $path, null, null, $options);
        self::$pdo->exec('PRAGMA busy_timeout = 30000');
        self::$pdo->exec('PRAGMA foreign_keys = ON');
        return self::$pdo;
    }

    /** @param list<mixed> $params */
    private static function run(string $sql, array $params): \PDOStatement
    {
        $statement = self::pdo()->prepare($sql);
        foreach (array_values($params) as $i => $value) {
            if (is_bool($value)) {
                // SQLite stores booleans as 0/1, PostgreSQL as a real boolean.
                self::$pg
                    ? $statement->bindValue($i + 1, $value ? 'true' : 'false')
                    : $statement->bindValue($i + 1, (int) $value, PDO::PARAM_INT);
                continue;
            }
            $statement->bindValue($i + 1, is_float($value) ? (string) $value : $value, match (true) {
                is_int($value) => PDO::PARAM_INT,
                $value === null => PDO::PARAM_NULL,
                default => PDO::PARAM_STR,
            });
        }
        $statement->execute();
        return $statement;
    }

    /** @param list<mixed> $params @return list<array<string,mixed>> */
    public static function rows(string $sql, array $params = []): array
    {
        return self::run($sql, $params)->fetchAll();
    }

    /** @param list<mixed> $params @return array<string,mixed>|null */
    public static function row(string $sql, array $params = []): ?array
    {
        return self::run($sql, $params)->fetch() ?: null;
    }

    /** @param list<mixed> $params */
    public static function value(string $sql, array $params = []): mixed
    {
        $value = self::run($sql, $params)->fetchColumn();
        return $value === false ? null : $value;
    }

    /** @param list<mixed> $params */
    public static function exec(string $sql, array $params = []): int
    {
        return self::run($sql, $params)->rowCount();
    }

    /** @param array<string,mixed> $values */
    public static function insert(string $table, array $values, ?string $returning = 'id'): mixed
    {
        $sql = sprintf('INSERT INTO %s (%s) VALUES (%s)', $table, implode(', ', array_keys($values)), self::marks($values));
        if ($returning === null) {
            self::exec($sql, array_values($values));
            return null;
        }
        return self::value("$sql RETURNING $returning", array_values($values));
    }

    /** @param array<mixed> $values */
    public static function marks(array $values): string
    {
        return implode(', ', array_fill(0, max(1, count($values)), '?'));
    }

    /** Row lock on PostgreSQL. SQLite transactions already hold the write lock (BEGIN IMMEDIATE). */
    public static function forUpdate(): string
    {
        self::pdo();
        return self::$pg ? ' FOR UPDATE' : '';
    }

    /**
     * @template T
     * @param callable():T $work
     * @return T
     */
    public static function transaction(callable $work): mixed
    {
        if (self::$depth > 0) {
            return $work();
        }
        $pdo = self::pdo();
        $pdo->exec(self::$pg ? 'BEGIN' : 'BEGIN IMMEDIATE');
        self::$depth++;
        try {
            $result = $work();
            $pdo->exec('COMMIT');
            return $result;
        } catch (\Throwable $e) {
            $pdo->exec('ROLLBACK');
            throw $e;
        } finally {
            self::$depth--;
        }
    }

    public static function isUniqueViolation(\PDOException $e): bool
    {
        return in_array((string) $e->getCode(), ['23505', '23000'], true);
    }

    /** UTC timestamp in the format Django stores. */
    public static function time(string $modifier = 'now'): string
    {
        return (new DateTimeImmutable($modifier, new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u') . (self::isPg() ? '+00' : '');
    }

    public static function parse(?string $value): ?DateTimeImmutable
    {
        return $value === null ? null : new DateTimeImmutable($value, new DateTimeZone('UTC'));
    }

    /** ISO timestamp in the institution's timezone, as Django REST Framework renders it. */
    public static function iso(?string $value): ?string
    {
        $date = self::parse($value)?->setTimezone(new DateTimeZone('Asia/Kolkata'));
        return $date?->format((int) $date->format('u') === 0 ? 'Y-m-d\TH:i:sP' : 'Y-m-d\TH:i:s.uP');
    }

    /** ISO timestamp left in UTC, where Django returns a raw datetime instead of a serializer field. */
    public static function isoUtc(?string $value): ?string
    {
        return self::parse($value)?->format('Y-m-d\TH:i:s.uP');
    }

    /** Idempotency keys: SQLite keeps UUIDs as 32 hex characters, PostgreSQL uses its uuid type. */
    public static function uuid(string $uuid): string
    {
        return self::isPg() ? $uuid : str_replace('-', '', $uuid);
    }

    private static function isPg(): bool
    {
        self::pdo();
        return self::$pg;
    }
}
