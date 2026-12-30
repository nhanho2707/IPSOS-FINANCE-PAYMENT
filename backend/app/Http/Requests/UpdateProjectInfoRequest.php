<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateProjectInfoRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'internal_code' => [
                'required', 'string', 'max:255',
                // Survey links look a project up by both together.
                Rule::unique('projects')->where('project_name', $this->input('project_name'))->ignore($this->route('projectId')),
            ],
            'project_name' => ['required', 'string', 'max:255'],
            'symphony' => ['nullable', 'string', 'max:255'],
        ];
    }

    public function messages(): array
    {
        return ['internal_code.unique' => 'Project Name and Internal Code already exist.'];
    }
}
