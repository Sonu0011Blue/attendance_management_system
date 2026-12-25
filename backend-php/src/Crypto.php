<?php
declare(strict_types=1);

namespace Ams;

/** Byte-compatible with Django's password hashes, Fernet-encrypted TOTP secrets and recovery codes. */
final class Crypto
{
    public static function b64url(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    private static function unb64url(string $text): string|false
    {
        return base64_decode(strtr($text, '-_', '+/'), false);
    }

    public static function verifyPassword(string $password, string $encoded): bool
    {
        $parts = explode('$', $encoded);
        if (count($parts) !== 4 || $parts[0] !== 'pbkdf2_sha256') {
            // Unknown or unusable hash: spend comparable time so accounts cannot be enumerated.
            hash_pbkdf2('sha256', $password, 'timing-equaliser', 1_000_000, 32, true);
            return false;
        }
        $actual = base64_encode(hash_pbkdf2('sha256', $password, $parts[2], (int) $parts[1], 32, true));
        return hash_equals($parts[3], $actual);
    }

    private static function fernetKey(string $key): string
    {
        $raw = self::unb64url($key);
        return $raw !== false && strlen($raw) === 32 ? $raw : hash('sha256', $key, true);
    }

    public static function decryptMfaSecret(string $token): string
    {
        $key = Config::get('MFA_ENCRYPTION_KEY');
        if ($key === '') {
            if (!Config::debug()) {
                throw new \RuntimeException('MFA_ENCRYPTION_KEY is not configured.');
            }
            $keys = [hash_pbkdf2('sha256', Config::get('SECRET_KEY'), 'gcoek_ams_mfa_storage_pepper_2026', 100_000, 32, true)];
        } else {
            $keys = [self::fernetKey($key)];
        }
        if (($previous = Config::get('MFA_ENCRYPTION_KEY_PREVIOUS')) !== '') {
            $keys[] = self::fernetKey($previous);
        }
        $data = (string) self::unb64url($token);
        foreach ($keys as $k) {
            $body = substr($data, 0, -32);
            if (strlen($data) < 73 || !hash_equals(hash_hmac('sha256', $body, substr($k, 0, 16), true), substr($data, -32))) {
                continue;
            }
            $plain = openssl_decrypt(substr($body, 25), 'aes-128-cbc', substr($k, 16), OPENSSL_RAW_DATA, substr($body, 9, 16));
            if ($plain !== false) {
                return $plain;
            }
        }
        throw new \RuntimeException('Authenticator secret cannot be decrypted with the configured key.');
    }

    public static function totp(string $base32Secret, int $step): string
    {
        $bits = '';
        foreach (str_split(strtoupper(rtrim(str_replace(' ', '', $base32Secret), '='))) as $char) {
            $bits .= str_pad(decbin((int) strpos('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', $char)), 5, '0', STR_PAD_LEFT);
        }
        $key = '';
        foreach (str_split($bits, 8) as $byte) {
            $key .= strlen($byte) === 8 ? chr((int) bindec($byte)) : '';
        }
        $hash = hash_hmac('sha1', pack('J', $step), $key, true);
        $number = unpack('N', $hash, ord($hash[19]) & 0xF)[1] & 0x7FFFFFFF;
        return str_pad((string) ($number % 1_000_000), 6, '0', STR_PAD_LEFT);
    }

    /** @return array{0:bool,1:?int,2:?string} accepted, time step, error */
    public static function verifyTotp(string $secret, string $code, int $lastUsedStep): array
    {
        if (!preg_match('/^\d{6}$/', $code)) {
            return [false, null, 'Code must be 6 numeric digits.'];
        }
        $now = intdiv(time(), 30);
        foreach ([-1, 0, 1] as $drift) {
            if (hash_equals(self::totp($secret, $now + $drift), $code)) {
                return $now + $drift <= $lastUsedStep
                    ? [false, $now + $drift, 'This code has already been consumed. Please wait for the next 30-second code.']
                    : [true, $now + $drift, null];
            }
        }
        return [false, null, 'Invalid authentication code.'];
    }

    public static function recoveryHash(string $code, string $salt): string
    {
        return hash('sha256', $salt . ':' . str_replace(' ', '', strtoupper(trim($code))));
    }
}
