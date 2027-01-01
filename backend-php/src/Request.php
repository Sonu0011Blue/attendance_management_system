<?php
declare(strict_types=1);

namespace Ams;

final class Request
{
    /** @var array<string,mixed>|null */
    private static ?array $json = null;

    public static function header(string $name): string
    {
        return (string) ($_SERVER['HTTP_' . strtoupper(str_replace('-', '_', $name))] ?? '');
    }

    /** @return array<string,mixed> */
    public static function body(): array
    {
        if (self::$json === null) {
            $raw = (string) file_get_contents('php://input');
            $data = $raw === '' ? [] : json_decode($raw, true);
            if (!is_array($data)) {
                throw ApiError::invalid('JSON parse error.');
            }
            self::$json = $data;
        }
        return self::$json;
    }

    public static function text(string $name, bool $required = false, int $max = 10000): string
    {
        $value = self::body()[$name] ?? null;
        if (($value === null || $value === '') && $required) {
            throw ApiError::invalid("$name: This field is required.", [$name => ['This field is required.']]);
        }
        if ($value !== null && !is_scalar($value)) {
            throw ApiError::invalid("$name: Not a valid string.", [$name => ['Not a valid string.']]);
        }
        $text = trim((string) $value);
        if (mb_strlen($text) > $max) {
            throw ApiError::invalid("$name: Ensure this field has no more than $max characters.", [$name => ['Too long.']]);
        }
        return $text;
    }

    public static function query(string $name): string
    {
        $value = $_GET[$name] ?? '';
        return is_string($value) ? trim($value) : '';
    }

    /** Client address. Forwarded hops count only when added by our own proxies, read right to left. */
    public static function clientIp(): string
    {
        $peer = (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1');
        $trusted = Config::list('TRUSTED_PROXIES', '127.0.0.1,::1');
        if (!self::inRanges($peer, $trusted)) {
            return $peer;
        }
        foreach (array_reverse(array_filter(array_map('trim', explode(',', self::header('X-Forwarded-For'))))) as $hop) {
            if (!self::inRanges($hop, $trusted)) {
                return $hop;
            }
        }
        return $peer;
    }

    /** @param string[] $ranges */
    public static function inRanges(string $ip, array $ranges): bool
    {
        $address = @inet_pton($ip);
        if ($address === false) {
            return false;
        }
        foreach ($ranges as $range) {
            [$network, $prefix] = array_pad(explode('/', $range, 2), 2, null);
            $base = @inet_pton($network);
            if ($base === false || strlen($base) !== strlen($address)) {
                continue;
            }
            $bits = $prefix === null ? strlen($base) * 8 : (int) $prefix;
            $bytes = intdiv($bits, 8);
            $mask = chr((0xFF << (8 - $bits % 8)) & 0xFF);
            if (substr($address, 0, $bytes) === substr($base, 0, $bytes)
                && ($bits % 8 === 0 || ($address[$bytes] & $mask) === ($base[$bytes] & $mask))) {
                return true;
            }
        }
        return false;
    }
}
