<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    public function createApplication()
    {
        $application = require dirname(__DIR__).'/bootstrap/app.php';

        if ($application->configurationIsCached()) {
            throw new \RuntimeException('Tests refuse cached application configuration. Clear the local config cache first.');
        }

        $application = parent::createApplication();

        if ($application['config']->get('database.default') !== 'sqlite'
            || $application['config']->get('database.connections.sqlite.database') !== ':memory:'
            || $application['config']->get('database.connections.sqlite.url')) {
            throw new \RuntimeException('The regular test suite must use SQLite :memory:, never the shared database.');
        }

        return $application;
    }
}
