<?php

namespace App\Exports;

use App\Models\Project;
use App\Models\ProjectRespondent;
use App\Services\VinnetService;
use Illuminate\Database\Query\Builder;

/**
 * The list on the Gifts page of one project, with the columns of the export by project: who gets a gift, how much and
 * whether it was sent. Never add the voucher link, code or serial number: those are only given out by VoucherQrAccess.
 */
class GiftRecipientsExport extends TransactionsByProjectsExport
{
    /** @var array<string, ?int> */
    private array $prices = [];

    public function __construct(
        private readonly Project $project,
        private readonly ?string $searchTerm,
        private readonly ?string $giftStatus,
        ?string $userName,
        VinnetService $vinnetService
    ) {
        parent::__construct([$project->id], $userName, $vinnetService);
    }

    // The same rows as the page, also the ones without a channel yet.
    protected function chosenRespondents(Builder $query): Builder
    {
        $listed = ProjectRespondent::query()
            ->where('project_id', $this->project->id)
            ->search($this->searchTerm)
            ->when($this->giftStatus, fn ($respondents, $status) => $respondents->withGiftStatus($status))
            ->select('id');

        return $query->whereIn('pr.id', $listed->toBase());
    }

    protected function sheetName(): string
    {
        return 'Gift recipients';
    }

    // A waiting gift has no transaction yet, so its amount is the one the page shows. Nothing was paid for a failed
    // or a test gift: their amount stays empty, as in the export by project.
    public function map($row): array
    {
        if ($row->amount === null && $row->project_respondent_status === ProjectRespondent::STATUS_RESPONDENT_PENDING) {
            $row->amount = $row->gift_amount ?? $this->price($row->province_id, $row->price_level);
        }

        return parent::map($row);
    }

    public function query(): Builder
    {
        return parent::query()->addSelect(['pr.gift_amount', 'pr.province_id', 'pr.price_level']);
    }

    private function price(?int $provinceId, ?string $level): ?int
    {
        return $this->prices["{$provinceId}|{$level}"] ??= rescue(fn () => $this->project->getPriceForProvince($provinceId, $level), null, false);
    }
}
