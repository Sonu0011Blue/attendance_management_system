<?php
declare(strict_types=1);

namespace Ams;

/** Sends login codes. `console` logs them (development only); `smtp` delivers with STARTTLS or implicit TLS. */
final class Mailer
{
    public static function send(string $to, string $subject, string $body): void
    {
        if (Config::get('EMAIL_PROVIDER', 'console') !== 'smtp') {
            if (!Config::debug()) {
                throw new \RuntimeException('Console email is not allowed when DEBUG is off.');
            }
            error_log("[SIMULATED Console Email - NOT DELIVERED] TO: $to | SUBJECT: $subject");
            return;
        }
        $host = Config::get('EMAIL_HOST');
        $implicitTls = Config::bool('EMAIL_USE_SSL');
        $socket = stream_socket_client(($implicitTls ? 'ssl://' : 'tcp://') . $host . ':' . Config::get('EMAIL_PORT', '587'), $code, $error, 10);
        if ($socket === false) {
            throw new \RuntimeException("SMTP connection failed: $error");
        }
        stream_set_timeout($socket, 15);
        try {
            self::expect($socket, null, 220);
            self::expect($socket, 'EHLO ams', 250);
            if (!$implicitTls && Config::bool('EMAIL_USE_TLS', true)) {
                self::expect($socket, 'STARTTLS', 220);
                if (stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) !== true) {
                    throw new \RuntimeException('SMTP STARTTLS negotiation failed.');
                }
                self::expect($socket, 'EHLO ams', 250);
            }
            if (Config::get('EMAIL_HOST_PASSWORD') !== '') {
                self::expect($socket, 'AUTH LOGIN', 334);
                self::expect($socket, base64_encode(Config::get('EMAIL_HOST_USER')), 334);
                self::expect($socket, base64_encode(Config::get('EMAIL_HOST_PASSWORD')), 235);
            }
            $from = Config::get('DEFAULT_FROM_EMAIL', 'ams-alerts@localhost');
            $address = preg_match('/<([^>]+)>/', $from, $m) ? $m[1] : $from;
            self::expect($socket, "MAIL FROM:<$address>", 250);
            self::expect($socket, "RCPT TO:<$to>", 250);
            self::expect($socket, 'DATA', 354);
            $clean = fn (string $value): string => str_replace(["\r", "\n"], '', $value);
            $message = implode("\r\n", [
                'From: ' . $clean($from), 'To: ' . $clean($to),
                'Subject: =?UTF-8?B?' . base64_encode($clean($subject)) . '?=',
                'Date: ' . date(DATE_RFC2822), 'Message-ID: <' . bin2hex(random_bytes(16)) . '@ams>',
                'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64',
                '', chunk_split(base64_encode($body)),
            ]);
            self::expect($socket, $message . "\r\n.", 250);
            fwrite($socket, "QUIT\r\n");
        } finally {
            fclose($socket);
        }
    }

    /** @param resource $socket */
    private static function expect($socket, ?string $command, int $code): void
    {
        if ($command !== null) {
            fwrite($socket, $command . "\r\n");
        }
        do {
            $line = (string) fgets($socket, 1024);
        } while (isset($line[3]) && $line[3] === '-');
        if ((int) substr($line, 0, 3) !== $code) {
            throw new \RuntimeException('SMTP server replied unexpectedly: ' . trim($line));
        }
    }
}
