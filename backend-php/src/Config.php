<?php
declare(strict_types=1);

namespace Ams;

/** Environment-driven settings. Variable names match the Django backend so one .env serves both. */
final class Config
{
    public static function get(string $name, string $default = ''): string
    {
        $value = getenv($name);
        return $value === false || $value === '' ? $default : $value;
    }

    public static function bool(string $name, bool $default = false): bool
    {
        return in_array(strtolower(self::get($name, $default ? 'true' : 'false')), ['true', '1', 'yes'], true);
    }

    /** @return string[] */
    public static function list(string $name, string $default = ''): array
    {
        return array_values(array_filter(array_map('trim', explode(',', self::get($name, $default)))));
    }

    public static function debug(): bool
    {
        return self::bool('DEBUG');
    }

    /** Refuse to serve with an unsafe production configuration. */
    public static function assertSafe(): void
    {
        if (self::debug()) {
            return;
        }
        if (self::get('MFA_ENCRYPTION_KEY') === '') {
            throw new \RuntimeException('MFA_ENCRYPTION_KEY is required when DEBUG is off.');
        }
        if (self::get('DATABASE_URL') === '') {
            throw new \RuntimeException('DATABASE_URL (PostgreSQL) is required when DEBUG is off.');
        }
        if (self::get('EMAIL_PROVIDER', 'console') !== 'smtp') {
            throw new \RuntimeException('EMAIL_PROVIDER=smtp is required when DEBUG is off, or login codes would only be logged.');
        }
    }
}
