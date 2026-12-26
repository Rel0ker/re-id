<?php
declare(strict_types=1);

final class ReID {
    private const ISSUER = 'https://id-re.ru';

    public function __construct(private string $id, private string $secret, private string $redirect) {}

    private function encode(string $value): string {
        return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
    }

    public function begin(): array {
        $state = $this->encode(random_bytes(32));
        $verifier = $this->encode(random_bytes(32));
        $url = self::ISSUER.'/oauth/authorize?'.http_build_query([
            'client_id'=>$this->id, 'redirect_uri'=>$this->redirect,
            'response_type'=>'code', 'scope'=>'openid email profile', 'state'=>$state,
            'code_challenge_method'=>'S256', 'code_challenge'=>$this->encode(hash('sha256', $verifier, true))
        ]);
        return [$url, ['state'=>$state, 'verifier'=>$verifier, 'expires'=>time()+600]];
    }

    private function request(string $path, array $options): array {
        $ch = curl_init(self::ISSUER.$path);
        curl_setopt_array($ch, $options + [CURLOPT_RETURNTRANSFER=>true, CURLOPT_TIMEOUT=>10,
            CURLOPT_FOLLOWLOCATION=>false, CURLOPT_FAILONERROR=>true]);
        $data = curl_exec($ch);
        if ($data === false || curl_getinfo($ch, CURLINFO_RESPONSE_CODE)!==200)
            throw new RuntimeException('ReID request failed');
        return json_decode($data, true, 32, JSON_THROW_ON_ERROR);
    }

    public function finish(array $query, array &$txn): array {
        $state = $txn['state'] ?? null;
        unset($txn['state']);
        if (!$state || ($query['state'] ?? null)!==$state || ($query['iss'] ?? null)!==self::ISSUER
            || empty($query['code']) || $txn['expires']<time()) throw new RuntimeException('Invalid callback');
        $tokens = $this->request('/oauth/token', [CURLOPT_POSTFIELDS=>http_build_query([
            'grant_type'=>'authorization_code','client_id'=>$this->id,'client_secret'=>$this->secret,
            'code'=>$query['code'],'redirect_uri'=>$this->redirect,'code_verifier'=>$txn['verifier']
        ])]);
        $profile = $this->request('/userinfo', [CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$tokens['access_token']]]);
        if (empty($profile['sub'])) throw new RuntimeException('Missing subject');
        return ['iss'=>self::ISSUER] + $profile;
    }
}
