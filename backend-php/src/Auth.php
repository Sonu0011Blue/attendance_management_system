<?php
declare(strict_types=1);

namespace Ams;

/** Email-code and authenticator sign-in, revocable tokens, and the current user. */
final class Auth
{
    private const COOKIE_AGE = 86400 * 30;
    private const LOCKED = 'Account temporarily locked due to repeated verification failures. Please wait 15 minutes.';

    /** @var array<string,mixed>|null */
    private static ?array $user = null;
    private static ?string $tokenHash = null;

    /** @return array<string,mixed> authenticated user row */
    public static function user(): array
    {
        if (self::$user !== null) {
            return self::$user;
        }
        $header = preg_match('/^(?:Bearer|Token)\s+(\S+)$/i', Request::header('Authorization'), $m) ? $m[1] : '';
        $cookie = is_string($_COOKIE['ams_token'] ?? null) ? $_COOKIE['ams_token'] : '';
        $viaCookie = false;
        $token = $header !== '' ? self::findToken($header) : null;
        if ($token === null && $cookie !== '') {
            $token = self::findToken($cookie);
            $viaCookie = true;
        }
        if ($token === null) {
            $message = $header === '' && $cookie === '' ? 'Authentication credentials were not provided.' : 'Invalid authentication token.';
            throw new ApiError(401, 'AUTHENTICATION_REQUIRED', $message);
        }
        $idle = '-' . (int) Config::get('TOKEN_IDLE_TIMEOUT_HOURS', '168') . ' hours';
        $lastUsed = Db::parse($token['last_used_at']);
        if (Db::parse($token['expires_at']) <= Db::parse(Db::time()) || ($lastUsed !== null && $lastUsed < Db::parse(Db::time($idle)))) {
            throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'Authentication token has expired.');
        }
        $user = self::loadUser('id', (int) $token['user_id']);
        if ($user === null || !$user['is_active']) {
            throw new ApiError(401, 'AUTHENTICATION_REQUIRED', 'User account is disabled.');
        }
        if ($viaCookie && !in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD', 'OPTIONS'], true)) {
            self::enforceCsrf();
        }
        if ($lastUsed === null || $lastUsed < Db::parse(Db::time('-5 minutes'))) {
            Db::exec('UPDATE accounts_usertoken SET last_used_at = ? WHERE key = ?', [Db::time(), $token['key']]);
        }
        self::$tokenHash = $token['key'];
        return self::$user = $user;
    }

    /** @return array<string,mixed>|null */
    private static function findToken(string $raw): ?array
    {
        $hash = hash('sha256', $raw);
        return Db::row('SELECT * FROM accounts_usertoken WHERE key_hash = ? OR key = ?', [$hash, $hash]);
    }

    /** @return array<string,mixed>|null */
    private static function loadUser(string $column, int|string $value): ?array
    {
        return Db::row(
            "SELECT u.*, d.name AS dept_name, d.code AS dept_code, d.institution_id AS dept_institution_id, m.is_enabled AS mfa_enabled
             FROM accounts_user u
             LEFT JOIN academics_department d ON d.id = u.department_id
             LEFT JOIN accounts_usermfa m ON m.user_id = u.id
             WHERE u.$column = ?",
            [$value],
        );
    }

    /** Cookie sessions must echo the readable csrftoken cookie and come from our own origin. */
    private static function enforceCsrf(): void
    {
        $cookie = is_string($_COOKIE['csrftoken'] ?? null) ? $_COOKIE['csrftoken'] : '';
        if ($cookie === '' || !hash_equals($cookie, Request::header('X-CSRFToken'))) {
            throw ApiError::denied('CSRF Failed: CSRF token missing or incorrect.');
        }
        $origin = Request::header('Origin');
        $sameHost = parse_url($origin, PHP_URL_HOST) . (($port = parse_url($origin, PHP_URL_PORT)) ? ":$port" : '') === Request::header('Host');
        $allowed = Config::list('CSRF_TRUSTED_ORIGINS', Config::debug() ? 'http://localhost:5173,http://127.0.0.1:5173' : '');
        if ($origin !== '' && !$sameHost && !in_array($origin, $allowed, true)) {
            throw ApiError::denied('CSRF Failed: Origin checking failed.');
        }
    }

    private static function email(): string
    {
        $email = strtolower(Request::text('email', true, 254));
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            throw ApiError::invalid('email: Enter a valid email address.', ['email' => ['Enter a valid email address.']]);
        }
        return $email;
    }

    private static function underLimit(string $identifier, int $limit): bool
    {
        return Db::transaction(function () use ($identifier, $limit): bool {
            Db::exec('DELETE FROM accounts_otpratelimit WHERE identifier = ? AND requested_at < ?', [$identifier, Db::time('-15 minutes')]);
            if ((int) Db::value('SELECT COUNT(*) FROM accounts_otpratelimit WHERE identifier = ?', [$identifier]) >= $limit) {
                return false;
            }
            Db::insert('accounts_otpratelimit', ['identifier' => $identifier, 'requested_at' => Db::time()]);
            return true;
        });
    }

    /** The campus shares one address, so it gets a far higher limit than strangers (see CAMPUS_NETWORKS in settings.py). */
    private static function ipLimit(int $default): int
    {
        return Request::inRanges(Request::clientIp(), Config::list('CAMPUS_NETWORKS', ''))
            ? max($default, (int) Config::get('CAMPUS_IP_LIMIT', '5000')) : $default;
    }

    /** @return array<string,mixed> */
    public static function requestOtp(): array
    {
        $email = self::email();
        if (!self::underLimit($email, Config::debug() ? 100 : 3)) {
            throw new ApiError(400, 'OTP_REQUEST_FAILED', 'Too many OTP requests for this email. Please wait 15 minutes.');
        }
        if (!self::underLimit('ip:' . Request::clientIp(), Config::debug() ? 100 : self::ipLimit(10))) {
            throw new ApiError(400, 'OTP_REQUEST_FAILED', 'Too many requests from your IP address. Please wait.');
        }
        $user = self::loadUser('email', $email);
        if ($user !== null && $user['is_active']) {
            $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            $salt = bin2hex(random_bytes(16));
            Db::transaction(function () use ($user, $code, $salt): void {
                Db::exec("UPDATE accounts_emailotp SET is_used = ? WHERE user_id = ? AND purpose = 'LOGIN' AND is_used = ?", [true, $user['id'], false]);
                Db::insert('accounts_emailotp', [
                    'user_id' => $user['id'], 'purpose' => 'LOGIN', 'otp_hash' => hash('sha256', "$salt:$code"), 'salt' => $salt,
                    'attempts_remaining' => 3, 'is_used' => false, 'expires_at' => Db::time('+5 minutes'), 'created_at' => Db::time(),
                ]);
            });
            Mailer::send($email, "Your AMS Login Code: $code", "Dear {$user['full_name']},\n\n"
                . "Your one-time authentication code for the College Attendance Management System is:\n\n    $code\n\n"
                . "This code is single-use and will expire in exactly 5 minutes.\n"
                . "If you did not initiate this login request, please contact the IT Administrator immediately.\n\nCollege Attendance Management Cell");
        }
        // Same answer either way, so the endpoint does not reveal which emails are registered.
        return ['success' => true, 'message' => 'If this email is registered, a one-time password has been sent.', 'expires_in_seconds' => 300];
    }

    /** @return array<string,mixed> */
    public static function verifyOtp(): array
    {
        $email = self::email();
        $code = Request::text('otp', true, 6);
        $fail = fn (string $message): ApiError => new ApiError(401, 'OTP_VERIFICATION_FAILED', $message);
        $user = self::loadUser('email', $email);
        if ($user === null || !$user['is_active']) {
            throw $fail('Invalid email or authentication code.');
        }
        // The attempt counter must be saved even on failure, so report errors after the transaction commits.
        $error = Db::transaction(function () use ($user, $code): ?string {
            // Only LOGIN codes: a password-change or recovery code must not open a session.
            $otp = Db::row("SELECT * FROM accounts_emailotp WHERE user_id = ? AND purpose = 'LOGIN' AND is_used = ? ORDER BY created_at DESC, id DESC LIMIT 1" . Db::forUpdate(), [$user['id'], false]);
            if ($otp === null || Db::parse($otp['expires_at']) < Db::parse(Db::time())) {
                return 'No active login code found. Please request a new one.';
            }
            $ok = hash_equals($otp['otp_hash'], hash('sha256', $otp['salt'] . ':' . $code));
            $left = $ok ? (int) $otp['attempts_remaining'] : (int) $otp['attempts_remaining'] - 1;
            Db::exec('UPDATE accounts_emailotp SET attempts_remaining = ?, is_used = ? WHERE id = ?', [max(0, $left), $ok || $left <= 0, $otp['id']]);
            return match (true) {
                $ok => null,
                $left > 0 => "Invalid code. $left attempt(s) remaining.",
                default => 'Maximum verification attempts exceeded. Code has been invalidated.',
            };
        });
        if ($error !== null) {
            throw $fail($error);
        }
        return ['success' => true, 'mfa_required' => false, 'token' => self::issueToken($user), 'user' => self::present($user)];
    }

    /** @return array<string,mixed> */
    public static function startAuthenticator(): array
    {
        $email = self::email();
        $password = Request::body()['password'] ?? null;
        if (!is_string($password) || $password === '') {
            throw ApiError::invalid('password: This field is required.', ['password' => ['This field is required.']]);
        }
        if (!self::underLimit('pwd_ip:' . Request::clientIp(), self::ipLimit(20)) || !self::underLimit("pwd_email:$email", 5)) {
            throw new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'Too many failed login attempts. Please wait 15 minutes.');
        }
        $user = self::loadUser('email', $email);
        $valid = Crypto::verifyPassword($password, $user !== null && $user['is_active'] ? (string) $user['password'] : '');
        if (!$valid) {
            throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
        }
        if (!$user['mfa_enabled']) {
            throw new ApiError(400, 'MFA_NOT_ENROLLED', 'Authenticator MFA is not enabled for this account. Please sign in with Email OTP.');
        }
        if (self::isLocked(Db::row('SELECT * FROM accounts_usermfa WHERE user_id = ?', [$user['id']]))) {
            throw new ApiError(429, 'MFA_ACCOUNT_LOCKED', self::LOCKED);
        }
        Db::exec('DELETE FROM accounts_otpratelimit WHERE identifier = ?', ["pwd_email:$email"]);
        $ticket = Crypto::b64url(random_bytes(32));
        Db::transaction(function () use ($user, $ticket): void {
            Db::exec('UPDATE accounts_mfaloginchallenge SET is_used = ? WHERE user_id = ? AND is_used = ?', [true, $user['id'], false]);
            Db::insert('accounts_mfaloginchallenge', [
                'ticket' => $ticket, 'user_id' => $user['id'], 'expires_at' => Db::time('+5 minutes'), 'is_used' => false, 'created_at' => Db::time(),
            ], null);
        });
        return ['success' => true, 'mfa_required' => true, 'mfa_ticket' => $ticket, 'message' => 'Password verified. Enter your authenticator code to complete sign-in.'];
    }

    /** @param array<string,mixed> $mfa */
    private static function isLocked(array $mfa): bool
    {
        return $mfa['locked_until'] !== null && Db::parse($mfa['locked_until']) > Db::parse(Db::time());
    }

    /** @return array<string,mixed> */
    public static function verifyMfa(): array
    {
        $ticket = Request::text('mfa_ticket', true, 64);
        $code = Request::text('code', false, 10);
        $recovery = Request::text('recovery_code', false, 20);
        if ($code === '' && $recovery === '') {
            throw ApiError::invalid('Either an authenticator code or a recovery code is required.');
        }
        // Failures are returned, not thrown, so the failed-attempt counter is committed.
        $result = Db::transaction(function () use ($ticket, $code, $recovery): array|ApiError {
            $challenge = Db::row('SELECT * FROM accounts_mfaloginchallenge WHERE ticket = ? AND is_used = ?' . Db::forUpdate(), [$ticket, false]);
            if ($challenge === null || Db::parse($challenge['expires_at']) <= Db::parse(Db::time())) {
                return new ApiError(401, 'MFA_CHALLENGE_EXPIRED', 'Authentication challenge expired or invalid. Please sign in again.');
            }
            $userId = (int) $challenge['user_id'];
            $mfa = Db::row('SELECT * FROM accounts_usermfa WHERE user_id = ? AND is_enabled = ?' . Db::forUpdate(), [$userId, true]);
            $user = self::loadUser('id', $userId);
            if ($mfa === null || $user === null || !$user['is_active']) {
                return new ApiError(400, 'MFA_NOT_CONFIGURED', 'Authenticator MFA is not enabled for this account.');
            }
            if (self::isLocked($mfa)) {
                return new ApiError(429, 'MFA_ACCOUNT_LOCKED', self::LOCKED);
            }
            if ($recovery !== '') {
                $ok = self::consumeRecoveryCode($userId, $recovery);
                $step = (int) $mfa['last_used_timestamp'];
                $failure = ['INVALID_RECOVERY_CODE', 'Invalid recovery code.'];
            } else {
                [$ok, $step, $error] = Crypto::verifyTotp(Crypto::decryptMfaSecret($mfa['encrypted_secret']), $code, (int) $mfa['last_used_timestamp']);
                $failure = ['INVALID_MFA_CODE', $error ?? 'Invalid authenticator code.'];
            }
            if (!$ok) {
                // An expired lock starts a fresh count, as in Django.
                $failed = ($mfa['locked_until'] === null ? (int) $mfa['failed_attempts'] : 0) + 1;
                Db::exec('UPDATE accounts_usermfa SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?', [$failed, $failed >= 5 ? Db::time('+15 minutes') : null, Db::time(), $mfa['id']]);
                return new ApiError(401, ...$failure);
            }
            Db::exec('UPDATE accounts_usermfa SET failed_attempts = 0, locked_until = NULL, last_used_timestamp = ?, updated_at = ? WHERE id = ?', [$step, Db::time(), $mfa['id']]);
            Db::exec('UPDATE accounts_mfaloginchallenge SET is_used = ? WHERE ticket = ?', [true, $ticket]);
            $method = $recovery !== '' ? 'RECOVERY_CODE' : 'TOTP';
            Audit::log($user, 'UPDATE', 'UserMFA', $userId, [], ['mfa_auth_success' => true, 'method' => $method], "MFA authentication completed via $method", Request::clientIp());
            return $user;
        });
        if ($result instanceof ApiError) {
            throw $result;
        }
        return ['success' => true, 'token' => self::issueToken($result), 'user' => self::present($result)];
    }

    private static function consumeRecoveryCode(int $userId, string $candidate): bool
    {
        foreach (Db::rows('SELECT * FROM accounts_mfarecoverycode WHERE user_id = ? AND is_used = ?', [$userId, false]) as $code) {
            if (hash_equals($code['code_hash'], Crypto::recoveryHash($candidate, $code['salt']))) {
                return Db::exec('UPDATE accounts_mfarecoverycode SET is_used = ?, used_at = ? WHERE id = ? AND is_used = ?', [true, Db::time(), $code['id'], false]) === 1;
            }
        }
        return false;
    }

    /** @param array<string,mixed> $user */
    private static function issueToken(array $user): string
    {
        $raw = bin2hex(random_bytes(32));
        $hash = hash('sha256', $raw);
        Db::insert('accounts_usertoken', [
            'key' => $hash, 'key_hash' => $hash, 'user_id' => $user['id'], 'created_at' => Db::time(),
            'last_used_at' => Db::time(), 'expires_at' => Db::time('+30 days'),
        ], null);
        self::cookie('ams_token', $raw, true);
        self::cookie('csrftoken', bin2hex(random_bytes(32)), false);
        return $raw;
    }

    private static function cookie(string $name, string $value, bool $httpOnly): void
    {
        setcookie($name, $value, [
            'expires' => $value === '' ? 1 : time() + self::COOKIE_AGE, 'path' => '/',
            'secure' => !Config::debug(), 'httponly' => $httpOnly, 'samesite' => 'Lax',
        ]);
    }

    /** @return array<string,mixed> */
    public static function logout(): array
    {
        self::user();
        Db::exec('DELETE FROM accounts_usertoken WHERE key = ?', [self::$tokenHash]);
        self::cookie('ams_token', '', true);
        return ['success' => true, 'message' => 'Logged out successfully.'];
    }

    /** @return array<string,mixed> */
    public static function logoutAll(): array
    {
        $user = self::user();
        $count = Db::exec('DELETE FROM accounts_usertoken WHERE user_id = ?', [$user['id']]);
        Audit::log($user, 'UPDATE', 'UserToken', $user['id'], [], [], "Signed out of all $count active session(s)", Request::clientIp());
        self::cookie('ams_token', '', true);
        return ['success' => true, 'revoked_sessions' => $count, 'message' => 'All sessions signed out.'];
    }

    /** @param array<string,mixed> $user @return array<string,mixed> */
    public static function present(array $user): array
    {
        $inst = Db::row('SELECT * FROM institutions_institution WHERE id = ?', [$user['institution_id'] ?? $user['dept_institution_id']]);
        return [
            'id' => (int) $user['id'], 'email' => $user['email'], 'full_name' => $user['full_name'], 'role' => $user['role'],
            'department' => $user['department_id'],
            'department_details' => $user['department_id'] === null ? null : ['id' => $user['department_id'], 'name' => $user['dept_name'], 'code' => $user['dept_code']],
            'institution' => $user['institution_id'],
            'institution_details' => $inst === null ? null : array_intersect_key($inst, array_flip(['id', 'name', 'code', 'short_name', 'app_display_name', 'status_badge', 'logo_url'])),
            'phone_number' => $user['phone_number'], 'is_active' => (bool) $user['is_active'], 'created_at' => Db::iso($user['created_at']),
            'mfa_enabled' => (bool) $user['mfa_enabled'], 'has_usable_password' => !str_starts_with((string) $user['password'], '!'),
            'last_password_changed_at' => Db::iso($user['last_password_changed_at']), 'last_login' => Db::iso($user['last_login']), 'email_verified' => true,
        ];
    }
}
