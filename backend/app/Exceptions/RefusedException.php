<?php

namespace App\Exceptions;

use Exception;
use Illuminate\Http\JsonResponse;

abstract class RefusedException extends Exception
{
    public function __construct(string $message, private readonly int $status, private readonly array $data = [])
    {
        parent::__construct($message, $status);
    }

    // A refused step is an answer for the user, not an incident for the log.
    public function report(): bool
    {
        return true;
    }

    public function render(): JsonResponse
    {
        return response()->json([
            'status_code' => $this->status,
            'message' => $this->getMessage(),
        ] + ($this->data ? ['data' => $this->data] : []), $this->status);
    }
}
