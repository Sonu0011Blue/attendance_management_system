<?php
declare(strict_types=1);

namespace Ams;

/** Authorisation rules mirrored from Django's apps/common/policy.py. Everything fails closed. */
final class Policy
{
    private const OVERSIGHT = ['ADMIN', 'PRINCIPAL', 'INSTITUTE_OFFICE'];

    /** @param array<string,mixed> $user @param array<string,mixed> $session */
    public static function canViewSession(array $user, array $session): bool
    {
        if ($user['role'] === 'PLATFORM_ADMIN') {
            return true;
        }
        return self::sameInstitution($user, $session['institution_id']) && match (true) {
            in_array($user['role'], self::OVERSIGHT, true) => true,
            $user['role'] === 'HOD' => $user['department_id'] !== null && (int) $user['department_id'] === (int) $session['division_department_id'],
            $user['role'] === 'FACULTY' => (int) $session['faculty_id'] === (int) $user['id'],
            default => false,
        };
    }

    /** Only the assigned lecturer may write marks. @param array<string,mixed> $user @param array<string,mixed> $session */
    public static function canWriteAttendance(array $user, array $session): bool
    {
        return $user['role'] === 'FACULTY' && self::sameInstitution($user, $session['institution_id'])
            && (int) $session['faculty_id'] === (int) $user['id'];
    }

    /** @param array<string,mixed> $user @param array<string,mixed> $student */
    public static function canViewStudent(array $user, array $student): bool
    {
        if ($user['role'] === 'PLATFORM_ADMIN') {
            return true;
        }
        return self::sameInstitution($user, $student['institution_id']) && match (true) {
            in_array($user['role'], self::OVERSIGHT, true) => true,
            $user['role'] === 'HOD' => $user['department_id'] !== null && (int) $user['department_id'] === (int) $student['department_id'],
            $user['role'] === 'FACULTY' => $student['division_id'] !== null && self::teaches((int) $user['id'], (int) $student['division_id']),
            default => false,
        };
    }

    private static function teaches(int $userId, int $divisionId): bool
    {
        return Db::value(
            'SELECT 1 WHERE EXISTS (SELECT 1 FROM timetable_lecturesession WHERE faculty_id = ? AND division_id = ?)
             OR EXISTS (SELECT 1 FROM timetable_timetableslot WHERE faculty_id = ? AND division_id = ?)
             OR EXISTS (SELECT 1 FROM faculty_facultyassignment WHERE faculty_id = ? AND division_id = ? AND is_active = ?)',
            [$userId, $divisionId, $userId, $divisionId, $userId, $divisionId, true],
        ) !== null;
    }

    /** @param array<string,mixed> $user */
    private static function sameInstitution(array $user, mixed $institutionId): bool
    {
        return $user['institution_id'] !== null && $institutionId !== null && (int) $user['institution_id'] === (int) $institutionId;
    }

    /**
     * SQL condition restricting a list to the user's institution.
     * @param array<string,mixed> $user
     * @return array{0:string,1:list<mixed>}
     */
    public static function tenant(array $user, string $column): array
    {
        if ($user['role'] === 'PLATFORM_ADMIN') {
            $context = Request::header('X-Institution-Context');
            return ctype_digit($context) ? ["$column = ?", [(int) $context]] : ['1 = 1', []];
        }
        return $user['institution_id'] === null ? ['1 = 0', []] : ["$column = ?", [(int) $user['institution_id']]];
    }
}
