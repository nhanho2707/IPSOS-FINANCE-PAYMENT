<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class SaveOperationsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'data' => 'required|array',
            'data.daily_interview_target' => 'required|int',
            'data.target_for_interviewers' => 'required|int',
            'data.interviewers_per_supervisor' => 'required|int',
        ];
    }
}
